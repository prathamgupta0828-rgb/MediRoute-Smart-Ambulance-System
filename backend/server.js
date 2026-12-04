
require("dotenv").config();

const express = require("express");
const mongoose = require("mongoose");
const cors = require("cors");
const jwt = require("jsonwebtoken");
const bcrypt = require("bcryptjs");
const path = require("path");

const app = express();

const allowedOrigins = new Set([
  process.env.CLIENT_URL,
  "http://localhost:5173",
  "http://127.0.0.1:5173"
].filter(Boolean));
const localDevelopmentOrigin = /^http:\/\/(?:localhost|127(?:\.\d{1,3}){3}|10(?:\.\d{1,3}){3}|192\.168(?:\.\d{1,3}){2}|172\.(?:1[6-9]|2\d|3[01])(?:\.\d{1,3}){2}):5173$/;

app.use(cors({
  origin(origin, callback) {
    if (!origin || allowedOrigins.has(origin) || localDevelopmentOrigin.test(origin)) {
      callback(null, true);
      return;
    }
    callback(new Error("Origin is not allowed by CORS."));
  }
}));
app.use(express.json());

// DATABASE MODELS

const userSchema = new mongoose.Schema({
  name: String,
  email: { type: String, unique: true },
  phone: String,
  passwordHash: { type: String, select: false },
  isOnline: { type: Boolean, default: false },
  lastSeenAt: { type: Date, default: null },
  pendingEmergency: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Emergency",
    default: null
  },
  role: {
    type: String,
    enum: ["Admin", "Patient", "Driver", "Hospital"]
  }
}, { timestamps: true });

const ambulanceSchema = new mongoose.Schema({
  code: { type: String, unique: true },
  driverName: String,
  driverId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    unique: true,
    sparse: true
  },
  status: {
    type: String,
    enum: ["Available", "Busy", "Offline"],
    default: "Available"
  }
});

const hospitalSchema = new mongoose.Schema({
  name: String,
  address: String,
  doctors: [{
    name: { type: String, required: true, trim: true },
    specialty: { type: String, required: true, trim: true },
    isAvailable: { type: Boolean, default: true },
    days: { type: [String], default: [] },
    startTime: { type: String, required: true },
    endTime: { type: String, required: true }
  }],
  resources: {
    generalBeds: { type: Number, default: 0 },
    icuBeds: { type: Number, default: 0 },
    ventilators: { type: Number, default: 0 },
    bloodUnits: { type: Number, default: 0 }
  }
});

const emergencySchema = new mongoose.Schema({
  requestCode: String,
  patientName: String,
  patient: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    default: null
  },
  patientEmail: String,
  emergencyType: String,
  details: String,
  location: String,
  assignedDriver: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    default: null
  },
  offeredDrivers: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: "User"
  }],
  driverResponse: {
    type: String,
    enum: ["Waiting", "Pending", "Accepted", "Rejected"],
    default: "Waiting"
  },
  status: {
    type: String,
    default: "Requested"
  },
  ambulance: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Ambulance",
    default: null
  },
  hospital: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Hospital",
    default: null
  },
  etaMinutes: Number
}, { timestamps: true });

const User = mongoose.model("User", userSchema);
const Ambulance = mongoose.model("Ambulance", ambulanceSchema);
const Hospital = mongoose.model("Hospital", hospitalSchema);
const Emergency = mongoose.model("Emergency", emergencySchema);
const DRIVER_PRESENCE_TIMEOUT_MS = 120000;

async function assignVehicleToDriver(driver) {
  const existingVehicle = await Ambulance.findOne({ driverId: driver._id });
  if (existingVehicle) return existingVehicle;

  const legacyVehicle = await Ambulance.findOneAndUpdate(
    { driverId: null, driverName: driver.name },
    { $set: { driverId: driver._id } },
    { new: true, sort: { code: 1 } }
  );
  if (legacyVehicle) return legacyVehicle;

  const registeredDriverNames = await User.distinct("name", {
    role: "Driver",
    _id: { $ne: driver._id }
  });
  const unassignedVehicle = await Ambulance.findOneAndUpdate(
    {
      driverId: null,
      driverName: { $nin: registeredDriverNames },
      status: { $in: ["Available", "Offline"] }
    },
    { $set: { driverId: driver._id, driverName: driver.name } },
    { new: true, sort: { code: 1 } }
  );
  if (unassignedVehicle) return unassignedVehicle;

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const codes = await Ambulance.find({ code: /^AMB-\d+$/ }).select("code");
    const nextNumber = codes.reduce((highest, item) => {
      const number = Number(item.code.slice(4));
      return Number.isInteger(number) ? Math.max(highest, number) : highest;
    }, 0) + 1;

    try {
      return await Ambulance.create({
        code: `AMB-${String(nextNumber).padStart(3, "0")}`,
        driverName: driver.name,
        driverId: driver._id,
        status: "Offline"
      });
    } catch (error) {
      if (error.code !== 11000) throw error;
      const concurrentlyAssigned = await Ambulance.findOne({ driverId: driver._id });
      if (concurrentlyAssigned) return concurrentlyAssigned;
    }
  }

  throw new Error("Could not assign a vehicle number to this driver.");
}

async function setDriverOnlineStatus(driver, isOnline) {
  driver.isOnline = isOnline;
  driver.lastSeenAt = isOnline ? new Date() : null;
  await driver.save();

  const vehicle = await assignVehicleToDriver(driver);
  if (vehicle.status !== "Busy") {
    vehicle.status = isOnline ? "Available" : "Offline";
    await vehicle.save();
  }

  if (isOnline) {
    await dispatchWaitingEmergencies();
  } else {
    await releasePendingEmergenciesForDriver(driver);
  }

  return vehicle;
}

async function expireStaleDrivers() {
  const lastSeenBefore = new Date(Date.now() - DRIVER_PRESENCE_TIMEOUT_MS);
  const staleFilter = {
    role: "Driver",
    isOnline: true,
    $or: [
      { lastSeenAt: null },
      { lastSeenAt: { $lt: lastSeenBefore } }
    ]
  };
  const staleDrivers = await User.find(staleFilter).select("_id");

  for (const staleDriver of staleDrivers) {
    const driver = await User.findOneAndUpdate(
      { ...staleFilter, _id: staleDriver._id },
      { $set: { isOnline: false, lastSeenAt: null } },
      { new: true }
    );
    if (!driver) continue;

    const vehicle = await findVehicleForDriver(driver);
    if (vehicle && vehicle.status !== "Busy") {
      vehicle.status = "Offline";
      await vehicle.save();
    }

    await releasePendingEmergenciesForDriver(driver);
  }
}

async function findVehicleForDriver(driver) {
  return Ambulance.findOne({
    $or: [
      { driverId: driver._id },
      { driverName: driver.name }
    ]
  }).sort({ code: 1 });
}

async function dispatchEmergencyToNextDriver(emergencyId) {
  const emergency = await Emergency.findById(emergencyId);
  if (
    !emergency ||
    !["Waiting", "Rejected"].includes(emergency.driverResponse) ||
    ["Completed", "Cancelled"].includes(emergency.status)
  ) {
    return emergency;
  }

  const excludedDriverIds = emergency.offeredDrivers || [];
  const drivers = await User.find({
    role: "Driver",
    isOnline: true,
    _id: { $nin: excludedDriverIds }
  }).sort({ createdAt: 1, _id: 1 });

  for (const driver of drivers) {
    const vehicle = await findVehicleForDriver(driver);
    if (!vehicle || vehicle.status !== "Available") continue;

    const hasOtherOffer = await Emergency.exists({
      assignedDriver: driver._id,
      driverResponse: "Pending",
      _id: { $ne: emergency._id }
    });
    if (hasOtherOffer) continue;

    const claimedDriver = await User.findOneAndUpdate(
      { _id: driver._id, role: "Driver", isOnline: true, pendingEmergency: null },
      { $set: { pendingEmergency: emergency._id } },
      { new: true }
    );
    if (!claimedDriver) continue;

    const offeredEmergency = await Emergency.findOneAndUpdate(
      {
        _id: emergency._id,
        assignedDriver: null,
        driverResponse: { $in: ["Waiting", "Rejected"] }
      },
      {
        $set: {
          assignedDriver: driver._id,
          driverResponse: "Pending",
          status: "Requested"
        },
        $addToSet: { offeredDrivers: driver._id }
      },
      { new: true }
    );

    if (offeredEmergency) return offeredEmergency;

    await User.updateOne(
      { _id: driver._id, pendingEmergency: emergency._id },
      { $set: { pendingEmergency: null } }
    );
  }

  await Emergency.updateOne(
    { _id: emergency._id, driverResponse: { $in: ["Waiting", "Rejected"] } },
    { $set: { assignedDriver: null, driverResponse: "Waiting", status: "Requested" } }
  );
  return Emergency.findById(emergency._id);
}

async function dispatchWaitingEmergencies() {
  const waiting = await Emergency.find({
    driverResponse: "Waiting",
    status: { $nin: ["Completed", "Cancelled"] }
  }).sort({ createdAt: 1 });

  for (const emergency of waiting) {
    await dispatchEmergencyToNextDriver(emergency._id);
  }
}

async function releasePendingEmergenciesForDriver(driver) {
  const pending = await Emergency.find({
    assignedDriver: driver._id,
    driverResponse: "Pending"
  }).select("_id");

  await Emergency.updateMany(
    { assignedDriver: driver._id, driverResponse: "Pending" },
    {
      $set: {
        assignedDriver: null,
        driverResponse: "Waiting",
        status: "Requested"
      }
    }
  );
  await User.updateOne(
    { _id: driver._id },
    { $set: { pendingEmergency: null } }
  );

  for (const emergency of pending) {
    await dispatchEmergencyToNextDriver(emergency._id);
  }
}

// AUTHENTICATION

function auth(req, res, next) {
  try {
    const header = req.headers.authorization || "";
    const token = header.startsWith("Bearer ")
      ? header.slice(7)
      : null;

    if (!token) {
      return res.status(401).json({ message: "Please login first." });
    }

    req.user = jwt.verify(token, process.env.JWT_SECRET);
    next();
  } catch {
    res.status(401).json({ message: "Invalid login session." });
  }
}

function allowRoles(...roles) {
  return (req, res, next) => {
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ message: "Access denied." });
    }
    next();
  };
}

function createSession(user, vehicle = null) {
  const token = jwt.sign(
    {
      id: user._id,
      name: user.name,
      role: user.role
    },
    process.env.JWT_SECRET,
    { expiresIn: "12h" }
  );

  return {
    token,
    user: {
      id: user._id,
      name: user.name,
      email: user.email,
      phone: user.phone,
      role: user.role,
      isOnline: user.isOnline === true,
      vehicleCode: vehicle ? vehicle.code : null
    }
  };
}

// HEALTH CHECK

app.get("/api/health", (req, res) => {
  res.json({ success: true, message: "MediRoute backend is running" });
});

// LOGIN

app.post("/api/login", async (req, res) => {
  try {
    const { email, password, role } = req.body;

    if (
      typeof email !== "string" ||
      typeof password !== "string" ||
      typeof role !== "string"
    ) {
      return res.status(400).json({
        message: "Login ID, password and account type are required."
      });
    }

    const user = await User.findOne({
      email: email.trim().toLowerCase()
    }).select("+passwordHash");

    if (!user || !user.passwordHash || !(await bcrypt.compare(password, user.passwordHash))) {
      return res.status(401).json({
        message: "Invalid login ID or password."
      });
    }

    if (user.role !== role) {
      return res.status(403).json({
        message: "This login ID does not belong to the selected account type."
      });
    }

    const vehicle = user.role === "Driver"
      ? await assignVehicleToDriver(user)
      : null;

    res.json(createSession(user, vehicle));
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

app.post("/api/signup", async (req, res) => {
  try {
    const { name, email, password, role, phone } = req.body;
    const signupRoles = ["Patient", "Driver", "Hospital"];

    if (
      typeof name !== "string" ||
      typeof email !== "string" ||
      typeof password !== "string" ||
      typeof role !== "string"
    ) {
      return res.status(400).json({
        message: "Name, email, password and account type are required."
      });
    }

    const normalizedName = name.trim();
    const normalizedEmail = email.trim().toLowerCase();

    if (normalizedName.length < 2) {
      return res.status(400).json({ message: "Name must be at least 2 characters." });
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      return res.status(400).json({ message: "Enter a valid email address." });
    }

    if (password.length < 8) {
      return res.status(400).json({
        message: "Password must be at least 8 characters."
      });
    }

    if (!signupRoles.includes(role)) {
      return res.status(403).json({
        message: "Public sign-up is available for Patient, Driver and Hospital accounts only."
      });
    }

    const normalizedPhone = typeof phone === "string" ? phone.trim() : "";
    const phoneDigits = normalizedPhone.replace(/\D/g, "");
    if (role === "Driver" && (phoneDigits.length < 10 || phoneDigits.length > 15)) {
      return res.status(400).json({
        message: "Drivers must provide a valid phone number (10 to 15 digits)."
      });
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const user = await User.create({
      name: normalizedName,
      email: normalizedEmail,
      phone: normalizedPhone || undefined,
      passwordHash,
      role
    });

    const vehicle = role === "Driver"
      ? await assignVehicleToDriver(user)
      : null;

    res.status(201).json(createSession(user, vehicle));
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        message: "An account with this email already exists."
      });
    }

    res.status(500).json({ message: error.message });
  }
});

app.get(
  "/api/driver/availability",
  auth,
  allowRoles("Driver"),
  async (req, res) => {
    const driver = await User.findById(req.user.id);
    if (!driver || driver.role !== "Driver") {
      return res.status(404).json({ message: "Driver account not found." });
    }

    const vehicle = await findVehicleForDriver(driver);
    res.json({
      isOnline: driver.isOnline === true,
      vehicleCode: vehicle?.code || null
    });
  }
);

app.post(
  "/api/driver/heartbeat",
  auth,
  allowRoles("Driver"),
  async (req, res) => {
    const driver = await User.findOneAndUpdate(
      { _id: req.user.id, role: "Driver", isOnline: true },
      { $set: { lastSeenAt: new Date() } },
      { new: true }
    ).select("_id");

    res.json({ isOnline: Boolean(driver) });
  }
);

app.patch(
  "/api/driver/availability",
  auth,
  allowRoles("Driver"),
  async (req, res) => {
    if (typeof req.body.isOnline !== "boolean") {
      return res.status(400).json({ message: "isOnline must be true or false." });
    }

    const driver = await User.findById(req.user.id);
    if (!driver || driver.role !== "Driver") {
      return res.status(404).json({ message: "Driver account not found." });
    }

    const vehicle = await setDriverOnlineStatus(driver, req.body.isOnline);
    res.json({
      isOnline: driver.isOnline,
      vehicleCode: vehicle.code,
      status: vehicle.status
    });
  }
);

// DASHBOARD

async function getRegisteredDriverAmbulanceFilter() {
  const driverNames = await User.distinct("name", { role: "Driver" });
  return { driverName: { $in: driverNames } };
}

app.get("/api/dashboard", auth, async (req, res) => {
  const ambulanceFilter = await getRegisteredDriverAmbulanceFilter();
  const [onlineDriverNames, activeAmbulanceIds] = await Promise.all([
    User.distinct("name", { role: "Driver", isOnline: true }),
    Emergency.distinct("ambulance", {
      status: { $nin: ["Completed", "Cancelled"] },
      ambulance: { $ne: null }
    })
  ]);
  const [ambulances, hospitals, emergencies, available] =
    await Promise.all([
      Ambulance.countDocuments(ambulanceFilter),
      Hospital.countDocuments(),
      Emergency.countDocuments({
        status: { $nin: ["Completed", "Cancelled"] }
      }),
      Ambulance.countDocuments({
        ...ambulanceFilter,
        driverName: { $in: onlineDriverNames },
        status: "Available",
        _id: { $nin: activeAmbulanceIds }
      })
    ]);

  res.json({
    ambulances,
    hospitals,
    emergencies,
    available
  });
});

// REGISTERED USER DIRECTORY

app.get(
  "/api/users",
  auth,
  allowRoles("Admin", "Hospital"),
  async (req, res) => {
    const filter = req.user.role === "Hospital"
      ? { role: "Patient" }
      : {};

    const users = await User.find(filter)
      .select("name email role createdAt")
      .sort({ createdAt: -1 });

    res.json(users);
  }
);

// AMBULANCES

app.get("/api/ambulances", auth, async (req, res) => {
  const ambulanceFilter = await getRegisteredDriverAmbulanceFilter();
  const [drivers, ambulances, activeAmbulanceIds] = await Promise.all([
    User.find({ role: "Driver" }).select("_id name isOnline").sort({ name: 1 }),
    Ambulance.find(ambulanceFilter).sort({ code: 1 }),
    Emergency.distinct("ambulance", {
      status: { $nin: ["Completed", "Cancelled"] },
      ambulance: { $ne: null }
    })
  ]);
  const activeAmbulanceIdSet = new Set(activeAmbulanceIds.map(id => id.toString()));
  const ambulancesByDriverId = new Map();
  const ambulancesByDriverName = new Map();
  ambulances.forEach(item => {
    if (item.driverId) ambulancesByDriverId.set(item.driverId.toString(), item);
    if (item.driverName) {
      ambulancesByDriverName.set(item.driverName.trim().toLowerCase(), item);
    }
  });
  const data = drivers.map(driver => {
    const ambulance = ambulancesByDriverId.get(driver._id.toString()) ||
      ambulancesByDriverName.get(driver.name.trim().toLowerCase());
    const status = !ambulance
      ? "Unassigned"
      : ambulance.status === "Busy" || activeAmbulanceIdSet.has(ambulance._id.toString())
        ? "Busy"
        : driver.isOnline
          ? "Available"
          : "Offline";

    return {
      driverId: driver._id,
      ambulanceId: ambulance?._id || null,
      code: ambulance?.code || null,
      driverName: driver.name,
      isOnline: driver.isOnline === true,
      status
    };
  });

  res.json(data);
});

app.patch(
  "/api/ambulances/:id",
  auth,
  allowRoles("Admin"),
  async (req, res) => {
    const { status } = req.body;
    if (!["Available", "Offline"].includes(status)) {
      return res.status(400).json({
        message: "Ambulance status must be Available or Offline."
      });
    }

    const item = await Ambulance.findById(req.params.id);

    if (!item) {
      return res.status(404).json({ message: "Ambulance not found." });
    }

    if (item.status === "Busy" || await Emergency.exists({
      ambulance: item._id,
      status: { $nin: ["Completed", "Cancelled"] }
    })) {
      return res.status(409).json({
        message: "An ambulance handling an active emergency cannot be changed."
      });
    }

    const driver = item.driverId
      ? await User.findOne({ _id: item.driverId, role: "Driver" })
      : await User.findOne({ name: item.driverName, role: "Driver" });

    if (!driver) {
      return res.status(409).json({
        message: "A registered driver could not be found for this ambulance."
      });
    }

    await setDriverOnlineStatus(driver, status === "Available");
    const updatedItem = await Ambulance.findById(item._id);
    res.json(updatedItem);
  }
);

// HOSPITALS

app.get("/api/hospitals", auth, async (req, res) => {
  const data = await Hospital.find();
  res.json(data);
});

app.patch(
  "/api/hospitals/:id",
  auth,
  allowRoles("Admin", "Hospital"),
  async (req, res) => {
    const fields = [
      "generalBeds", "icuBeds", "ventilators", "bloodUnits"
    ];

    const update = {};

    for (const field of fields) {
      if (req.body[field] !== undefined) {
        const value = Number(req.body[field]);

        if (!Number.isInteger(value) || value < 0) {
          return res.status(400).json({
            message: `${field} must be a positive whole number or zero.`
          });
        }

        update[`resources.${field}`] = value;
      }
    }

    if (req.body.doctors !== undefined) {
      if (!Array.isArray(req.body.doctors)) {
        return res.status(400).json({ message: "Doctors must be a list." });
      }

      const validDays = new Set(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]);
      const normalizedDoctors = [];
      for (const doctor of req.body.doctors) {
        if (!doctor || typeof doctor !== "object" || Array.isArray(doctor)) {
          return res.status(400).json({ message: "Each doctor entry must be an object." });
        }

        const name = typeof doctor.name === "string" ? doctor.name.trim() : "";
        const specialty = typeof doctor.specialty === "string"
          ? doctor.specialty.trim()
          : "";
        const days = Array.isArray(doctor.days)
          ? [...new Set(doctor.days)]
          : [];
        const validTime = value =>
          typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);

        if (name.length < 2 || name.length > 80 || !specialty || specialty.length > 80) {
          return res.status(400).json({
            message: "Each doctor needs a name and specialty (up to 80 characters)."
          });
        }
        if (
          typeof doctor.isAvailable !== "boolean" ||
          days.length === 0 ||
          days.some(day => !validDays.has(day))
        ) {
          return res.status(400).json({
            message: "Choose an availability status and at least one valid day for each doctor."
          });
        }
        if (
          !validTime(doctor.startTime) ||
          !validTime(doctor.endTime) ||
          doctor.startTime >= doctor.endTime
        ) {
          return res.status(400).json({
            message: "Doctor hours must be valid and the end time must follow the start time."
          });
        }

        normalizedDoctors.push({
          name,
          specialty,
          isAvailable: doctor.isAvailable,
          days,
          startTime: doctor.startTime,
          endTime: doctor.endTime
        });
      }
      update.doctors = normalizedDoctors;
    }

    const item = await Hospital.findByIdAndUpdate(
      req.params.id,
      { $set: update },
      { new: true, runValidators: true }
    );

    if (!item) {
      return res.status(404).json({ message: "Hospital not found." });
    }

    res.json(item);
  }
);

// CREATE SOS EMERGENCY

app.post(
  "/api/emergencies",
  auth,
  allowRoles("Patient", "Admin"),
  async (req, res) => {
    try {
      const { emergencyType, details, location } = req.body;

      if (!emergencyType || !location) {
        return res.status(400).json({
          message: "Emergency type and location are required."
        });
      }

      const patient = req.user.role === "Patient"
        ? await User.findById(req.user.id).select("name email")
        : null;

      if (req.user.role === "Patient" && !patient) {
        return res.status(401).json({ message: "Patient account could not be verified." });
      }

      const emergency = await Emergency.create({
        requestCode: "MR-" + Date.now().toString().slice(-7),
        patientName: patient ? patient.name : req.user.name,
        patient: patient ? patient._id : null,
        patientEmail: patient ? patient.email : undefined,
        emergencyType,
        details: details || "",
        location,
        status: "Requested",
        driverResponse: "Waiting"
      });

      await dispatchEmergencyToNextDriver(emergency._id);

      const result = await Emergency.findById(emergency._id)
        .populate("ambulance")
        .populate("hospital")
        .populate("patient", "name email")
        .populate("assignedDriver", "name email phone");

      res.status(201).json(result);
    } catch (error) {
      res.status(500).json({ message: error.message });
    }
  }
);

// VIEW EMERGENCIES

app.get("/api/emergencies", auth, async (req, res) => {
  const filter = {};
  if (req.user.role === "Driver") {
    filter.assignedDriver = req.user.id;
  } else if (req.user.role === "Patient") {
    filter.patient = req.user.id;
  }

  const query = Emergency.find(filter)
    .populate("ambulance hospital")
    .populate("assignedDriver", "name email phone")
    .sort({ createdAt: -1 });

  if (req.user.role === "Admin") {
    query.populate("patient", "name email");
  } else {
    query.select("-patientEmail");
  }

  const data = await query;

  res.json(data);
});

app.patch(
  "/api/emergencies/:id/response",
  auth,
  allowRoles("Driver"),
  async (req, res) => {
    const { action } = req.body;
    if (!["accept", "reject"].includes(action)) {
      return res.status(400).json({ message: "Choose accept or reject." });
    }

    const pendingQuery = {
      _id: req.params.id,
      assignedDriver: req.user.id,
      driverResponse: "Pending"
    };

    if (action === "reject") {
      const rejected = await Emergency.findOneAndUpdate(
        pendingQuery,
        {
          $set: {
            assignedDriver: null,
            driverResponse: "Rejected",
            status: "Requested"
          },
          $addToSet: { offeredDrivers: req.user.id }
        },
        { new: true }
      );

      if (!rejected) {
        return res.status(409).json({ message: "This SOS is no longer waiting for your response." });
      }

      await User.updateOne(
        { _id: req.user.id, pendingEmergency: rejected._id },
        { $set: { pendingEmergency: null } }
      );
      const nextDriverOffer = await dispatchEmergencyToNextDriver(rejected._id);

      return res.json({
        forwarded: nextDriverOffer?.driverResponse === "Pending",
        dispatchStatus: nextDriverOffer?.driverResponse || "Waiting"
      });
    }

    const driver = await User.findOne({
      _id: req.user.id,
      role: "Driver",
      isOnline: true
    });
    if (!driver) {
      return res.status(409).json({ message: "Go online before accepting an SOS." });
    }

    const ambulance = await Ambulance.findOneAndUpdate(
      {
        $or: [
          { driverId: driver._id },
          { driverName: driver.name }
        ],
        status: "Available"
      },
      { $set: { status: "Busy" } },
      { new: true, sort: { code: 1 } }
    );
    if (!ambulance) {
      return res.status(409).json({ message: "Your assigned ambulance is not available." });
    }

    const accepted = await Emergency.findOneAndUpdate(
      pendingQuery,
      {
        $set: {
          driverResponse: "Accepted",
          status: "Ambulance Assigned",
          ambulance: ambulance._id,
          etaMinutes: 12
        }
      },
      { new: true }
    );

    if (!accepted) {
      await Ambulance.updateOne(
        { _id: ambulance._id, status: "Busy" },
        { $set: { status: driver.isOnline ? "Available" : "Offline" } }
      );
      return res.status(409).json({ message: "This SOS is no longer waiting for your response." });
    }

    await User.updateOne(
      { _id: driver._id, pendingEmergency: accepted._id },
      { $set: { pendingEmergency: null } }
    );

    const result = await Emergency.findById(accepted._id)
      .populate("ambulance")
      .populate("hospital")
      .populate("patient", "name email")
      .populate("assignedDriver", "name email phone");

    res.json(result);
  }
);

// UPDATE EMERGENCY STATUS

app.patch(
  "/api/emergencies/:id",
  auth,
  allowRoles("Admin", "Driver", "Hospital"),
  async (req, res) => {
    const allowed = [
      "Ambulance Assigned",
      "En Route",
      "At Hospital",
      "Completed",
      "Cancelled"
    ];

    if (!allowed.includes(req.body.status)) {
      return res.status(400).json({ message: "Invalid status." });
    }

    const item = await Emergency.findById(req.params.id);
    if (!item) {
      return res.status(404).json({ message: "Emergency not found." });
    }

    if (
      req.user.role === "Driver" &&
      item.assignedDriver?.toString() !== req.user.id
    ) {
      return res.status(403).json({ message: "This emergency is not assigned to you." });
    }

    item.status = req.body.status;
    await item.save();

    if (["Completed", "Cancelled"].includes(item.status) && item.ambulance) {
      const ambulance = await Ambulance.findById(item.ambulance);
      const driver = ambulance?.driverId
        ? await User.findById(ambulance.driverId).select("isOnline")
        : null;
      await Ambulance.findByIdAndUpdate(
        item.ambulance,
        { status: driver?.isOnline ? "Available" : "Offline" }
      );
    }

    if (["Completed", "Cancelled"].includes(item.status)) {
      await dispatchWaitingEmergencies();
    }

    await item.populate("ambulance hospital assignedDriver");
    res.json(item);
  }
);

const frontendBuildPath = path.resolve(__dirname, "..", "dist");
app.use(express.static(frontendBuildPath));
app.use((req, res, next) => {
  if (req.method !== "GET" || req.path.startsWith("/api/")) {
    return next();
  }

  res.sendFile(path.join(frontendBuildPath, "index.html"), error => {
    if (error) next(error);
  });
});

// SERVER START

const PORT = process.env.PORT || 5000;

mongoose.connect(process.env.MONGODB_URI)
  .then(() => {
    console.log("MongoDB Connected Successfully");

    setInterval(() => {
      expireStaleDrivers().catch(error => {
        console.error("Could not expire stale driver sessions:", error.message);
      });
    }, 30000);

    app.listen(PORT, () => {
      console.log(`MediRoute running at http://localhost:${PORT}`);
    });
  })
  .catch(error => {
    console.error("Database connection error:", error.message);
  });
