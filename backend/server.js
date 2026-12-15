
require("dotenv").config();

const express = require("express");
const mongoose = require("mongoose");
const cors = require("cors");
const jwt = require("jsonwebtoken");
const bcrypt = require("bcryptjs");
const path = require("path");
const http = require("http");
const { Server: SocketServer } = require("socket.io");

const app = express();

let realtimeServer;

function sendRealtimeEvent(userId, eventName, payload) {
  if (!userId || !realtimeServer) return;
  realtimeServer.to(`user:${userId.toString()}`).emit(eventName, payload);
}


const allowedOrigins = new Set([
    process.env.CLIENT_URL,
    "https://medi-route-smart-ambulance-system.vercel.app",
    "http://localhost:5173",
    "http://127.0.0.1:5173"
].filter(Boolean));

const localDevelopmentOrigin = /^http:\/\/(?:localhost|127(?:\.\d{1,3}){3}|10(?:\.\d{1,3}){3}|192\.168(?:\.\d{1,3}){2}|172\.(?:1[6-9]|2\d|3[01])(?:\.\d{1,3}){2}):5173$/;

function corsOrigin(origin, callback) {
  if (!origin || allowedOrigins.has(origin) || localDevelopmentOrigin.test(origin)) {
    callback(null, true);
    return;
  }
  callback(new Error("Origin is not allowed by CORS."));
}

app.use(cors({ origin: corsOrigin }));
app.use(express.json({ limit: "5mb" }));

// DATABASE MODELS

const userSchema = new mongoose.Schema({
  name: String,
  email: { type: String, unique: true },
  phone: String,
  firstName: String,
  middleName: String,
  lastName: String,
  profilePhoto: String,
  dateOfBirth: Date,
  gender: String,
  mobileNumber: String,
  bloodGroup: String,
  address: String,
  city: String,
  state: String,
  pinCode: String,
  passwordHash: { type: String, select: false },
  isOnline: { type: Boolean, default: false },
  lastSeenAt: { type: Date, default: null },
  currentLatitude: { type: Number, default: null },
  currentLongitude: { type: Number, default: null },
  currentLocationAccuracy: { type: Number, default: null },
  currentLocationAddress: { type: String, default: "" },
  currentLocationUpdatedAt: { type: Date, default: null },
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
  registrationNumber: String,
  type: String,
  model: String,
  identificationNumber: String,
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
  },
  availabilityLocked: { type: Boolean, default: false }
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

const pickupCoordinatesSchema = new mongoose.Schema({
  latitude: {
    type: Number,
    required: true,
    min: -90,
    max: 90
  },
  longitude: {
    type: Number,
    required: true,
    min: -180,
    max: 180
  },
  accuracy: {
    type: Number,
    min: 0,
    default: null
  }
}, { _id: false });

const emergencySchema = new mongoose.Schema({
  requestId: { type: String, unique: true, index: true, sparse: true },
  requestCode: { type: String, unique: true, index: true },
  patientName: String,
  patientPhone: String,
  patient: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    default: null
  },
  patientEmail: String,
  emergencyType: String,
  details: String,
  location: String,
  pickupCoordinates: {
    type: pickupCoordinatesSchema,
    default: null
  },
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
    default: "PENDING"
  },
  requestStatus: {
    type: String,
    enum: [
      "PENDING",
      "SENT_TO_DRIVER",
      "ACCEPTED",
      "ASSIGNED",
      "DISMISSED",
      "FORWARDED_TO_NEXT_DRIVER",
      "NO_DRIVER_AVAILABLE"
    ],
    default: "PENDING"
  },
  acceptedAt: { type: Date, default: null },
  driverResponseHistory: [{
    driver: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User"
    },
    action: {
      type: String,
      enum: ["Accepted", "Dismissed"]
    },
    respondedAt: { type: Date, default: Date.now }
  }],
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

const appointmentSchema = new mongoose.Schema({
  patient: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  hospitalName: { type: String, required: true, trim: true },
  doctorName: { type: String, trim: true, default: "" },
  date: { type: String, required: true },
  time: { type: String, required: true },
  reason: { type: String, required: true, trim: true },
  status: { type: String, enum: ["Booked", "Completed", "Cancelled"], default: "Booked" }
}, { timestamps: true });

const User = mongoose.model("User", userSchema);
const Ambulance = mongoose.model("Ambulance", ambulanceSchema);
const Hospital = mongoose.model("Hospital", hospitalSchema);
const Emergency = mongoose.model("Emergency", emergencySchema);
const Appointment = mongoose.model("Appointment", appointmentSchema);
const DRIVER_PRESENCE_TIMEOUT_MS = 120000;
const PENDING_OFFER_TIMEOUT_MS = 120000;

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
  const activeAcceptedEmergency = isOnline
    ? await Emergency.exists({
      ambulance: vehicle._id,
      driverResponse: "Accepted",
      status: { $nin: ["Completed", "Cancelled"] }
    })
    : null;

  if (activeAcceptedEmergency) {
    vehicle.status = "Busy";
    vehicle.availabilityLocked = true;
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

async function expireStalePendingEmergencies() {
  const cutoff = new Date(Date.now() - PENDING_OFFER_TIMEOUT_MS);
  const stalePending = await Emergency.find({
    driverResponse: "Pending",
    status: { $in: ["Requested", "SENT_TO_DRIVER"] },
    updatedAt: { $lt: cutoff }
  }).select("_id assignedDriver");

  for (const emergency of stalePending) {
    const released = await Emergency.findOneAndUpdate(
      {
        _id: emergency._id,
        driverResponse: "Pending",
        status: { $in: ["Requested", "SENT_TO_DRIVER"] },
        updatedAt: { $lt: cutoff }
      },
      {
        $set: {
          assignedDriver: null,
          driverResponse: "Waiting",
          status: "PENDING",
          requestStatus: "PENDING"
        }
      },
      { new: true }
    );

    if (!released) continue;

    await User.updateOne(
      {
        _id: emergency.assignedDriver,
        pendingEmergency: emergency._id
      },
      { $set: { pendingEmergency: null } }
    );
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
  await expireStalePendingEmergencies();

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
      {
        _id: driver._id,
        role: "Driver",
        isOnline: true,
        $or: [
          { pendingEmergency: null },
          { pendingEmergency: emergency._id }
        ]
      },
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
          status: "SENT_TO_DRIVER",
          requestStatus: "SENT_TO_DRIVER"
        },
        $addToSet: { offeredDrivers: driver._id }
      },
      { new: true }
    );

    if (offeredEmergency) {
      const offer = await Emergency.findById(offeredEmergency._id)
        .populate("ambulance")
        .populate("patient", "name email phone mobileNumber bloodGroup address city state pinCode")
        .populate("assignedDriver", "name email phone profilePhoto");
      sendRealtimeEvent(driver._id, "sos:new-request", { emergency: offer });
      sendRealtimeEvent(offer.patient, "sos:status-update", {
        emergency: offer,
        status: "SENT_TO_DRIVER"
      });
      return offer;
    }

    await User.updateOne(
      { _id: driver._id, pendingEmergency: emergency._id },
      { $set: { pendingEmergency: null } }
    );
  }

  await Emergency.updateOne(
    { _id: emergency._id, driverResponse: { $in: ["Waiting", "Rejected"] } },
    {
      $set: {
        assignedDriver: null,
        driverResponse: "Waiting",
        status: "PENDING",
        requestStatus: "NO_DRIVER_AVAILABLE"
      }
    }
  );
  const unavailable = await Emergency.findById(emergency._id)
    .populate("patient", "name email phone mobileNumber");
  sendRealtimeEvent(unavailable.patient, "sos:no-driver-available", {
    emergency: unavailable
  });
  sendRealtimeEvent(unavailable.patient, "sos:status-update", {
    emergency: unavailable,
    status: "NO_DRIVER_AVAILABLE"
  });
  return unavailable;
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
        status: "PENDING",
        requestStatus: "PENDING"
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

// PATIENT PROFILE

app.get(
  "/api/patient/profile",
  auth,
  allowRoles("Patient"),
  async (req, res) => {
    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ message: "Patient account not found." });
    res.json({
      firstName: user.firstName || "",
      middleName: user.middleName || "",
      lastName: user.lastName || "",
      email: user.email || "",
      phone: user.phone || "",
      profilePhoto: user.profilePhoto || "",
      dateOfBirth: user.dateOfBirth || null,
      gender: user.gender || "",
      mobileNumber: user.mobileNumber || user.phone || "",
      bloodGroup: user.bloodGroup || "",
      address: user.address || "",
      city: user.city || "",
      state: user.state || "",
      pinCode: user.pinCode || ""
    });
  }
);

app.patch(
  "/api/patient/profile",
  auth,
  allowRoles("Patient"),
  async (req, res) => {
    try {
      const user = await User.findById(req.user.id);
      if (!user) return res.status(404).json({ message: "Patient account not found." });

      const body = req.body;
      const normalizedEmail = typeof body.email === "string"
        ? body.email.trim().toLowerCase()
        : user.email;
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
        return res.status(400).json({ message: "Enter a valid email address." });
      }

      const firstName = typeof body.firstName === "string" ? body.firstName.trim() : "";
      const middleName = typeof body.middleName === "string" ? body.middleName.trim() : "";
      const lastName = typeof body.lastName === "string" ? body.lastName.trim() : "";
      const fullName = [firstName, middleName, lastName].filter(Boolean).join(" ");
      const dateOfBirth = body.dateOfBirth ? new Date(body.dateOfBirth) : null;
      const mobileNumber = typeof body.mobileNumber === "string"
        ? body.mobileNumber.trim()
        : "";
      const phoneDigits = mobileNumber.replace(/\D/g, "");
      const pinCode = typeof body.pinCode === "string" ? body.pinCode.trim() : "";

      if (body.dateOfBirth && Number.isNaN(dateOfBirth.getTime())) {
        return res.status(400).json({ message: "Enter a valid date of birth." });
      }
      if (mobileNumber && (phoneDigits.length < 10 || phoneDigits.length > 15)) {
        return res.status(400).json({
          message: "Enter a valid mobile number (10 to 15 digits)."
        });
      }
      if (pinCode && !/^\d{6}$/.test(pinCode)) {
        return res.status(400).json({ message: "PIN code must contain 6 digits." });
      }

      user.firstName = firstName;
      user.middleName = middleName;
      user.lastName = lastName;
      user.name = fullName || user.name;
      user.email = normalizedEmail;
      user.profilePhoto = typeof body.profilePhoto === "string" ? body.profilePhoto : "";
      user.dateOfBirth = dateOfBirth;
      user.gender = typeof body.gender === "string" ? body.gender : "";
      user.mobileNumber = mobileNumber;
      user.phone = user.mobileNumber;
      user.bloodGroup = typeof body.bloodGroup === "string" ? body.bloodGroup : "";
      user.address = typeof body.address === "string" ? body.address.trim() : "";
      user.city = typeof body.city === "string" ? body.city.trim() : "";
      user.state = typeof body.state === "string" ? body.state.trim() : "";
      user.pinCode = pinCode;
      await user.save();

      res.json({ success: true, email: user.email, name: user.name });
    } catch (error) {
      if (error.code === 11000) {
        return res.status(409).json({ message: "This email is already registered." });
      }
      res.status(500).json({ message: error.message });
    }
  }
);

// PATIENT APPOINTMENTS

app.get(
  "/api/patient/appointments",
  auth,
  allowRoles("Patient"),
  async (req, res) => {
    const appointments = await Appointment.find({ patient: req.user.id })
      .sort({ date: 1, time: 1 });
    res.json(appointments);
  }
);

app.post(
  "/api/patient/appointments",
  auth,
  allowRoles("Patient"),
  async (req, res) => {
    try {
      const { hospitalName, doctorName, date, time, reason } = req.body;
      if (!hospitalName || !date || !time || !reason) {
        return res.status(400).json({
          message: "Hospital, date, time and reason are required."
        });
      }
      const appointment = await Appointment.create({
        patient: req.user.id,
        hospitalName: hospitalName.trim(),
        doctorName: typeof doctorName === "string" ? doctorName.trim() : "",
        date,
        time,
        reason: reason.trim()
      });
      res.status(201).json(appointment);
    } catch (error) {
      res.status(500).json({ message: error.message });
    }
  }
);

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
    if (vehicle) {
      const activeAcceptedEmergency = await Emergency.exists({
        ambulance: vehicle._id,
        driverResponse: "Accepted",
        status: { $nin: ["Completed", "Cancelled"] }
      });
      if (activeAcceptedEmergency && vehicle.status !== "Busy") {
        vehicle.status = "Busy";
        vehicle.availabilityLocked = true;
        await vehicle.save();
      }
    }
    res.json({
      isOnline: driver.isOnline === true,
      vehicleCode: vehicle?.code || null,
      status: vehicle?.status || "Unassigned"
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

app.post(
  "/api/driver/location",
  auth,
  allowRoles("Driver"),
  async (req, res) => {
    const {
      latitude,
      longitude,
      locationAccuracy,
      address
    } = req.body;

    if (
      typeof latitude !== "number" ||
      !Number.isFinite(latitude) ||
      latitude < -90 ||
      latitude > 90 ||
      typeof longitude !== "number" ||
      !Number.isFinite(longitude) ||
      longitude < -180 ||
      longitude > 180
    ) {
      return res.status(400).json({
        message: "Valid latitude and longitude are required."
      });
    }

    const accuracy = typeof locationAccuracy === "number" &&
      Number.isFinite(locationAccuracy) &&
      locationAccuracy >= 0
      ? locationAccuracy
      : null;

    const driver = await User.findOneAndUpdate(
      { _id: req.user.id, role: "Driver" },
      {
        $set: {
          currentLatitude: latitude,
          currentLongitude: longitude,
          currentLocationAccuracy: accuracy,
          currentLocationAddress:
            typeof address === "string" ? address.trim().slice(0, 500) : "",
          currentLocationUpdatedAt: new Date()
        }
      },
      { new: true }
    ).select("currentLatitude currentLongitude currentLocationAccuracy currentLocationAddress currentLocationUpdatedAt");

    if (!driver) {
      return res.status(404).json({ message: "Driver account not found." });
    }

    res.json(driver);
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
      driverResponse: "Accepted",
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
      driverResponse: "Accepted",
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
    const hasActiveEmergency = Boolean(
      ambulance && activeAmbulanceIdSet.has(ambulance._id.toString())
    );
    const status = !ambulance
      ? "Unassigned"
      : hasActiveEmergency
        ? "Busy"
        : ambulance.status;

    return {
      driverId: driver._id,
      ambulanceId: ambulance?._id || null,
      code: ambulance?.code || null,
      driverName: driver.name,
      isOnline: driver.isOnline === true,
      hasActiveEmergency,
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
    if (!["Available", "Busy", "Offline"].includes(status)) {
      return res.status(400).json({
        message: "Ambulance status must be Available, Busy or Offline."
      });
    }

    const item = await Ambulance.findById(req.params.id);

    if (!item) {
      return res.status(404).json({ message: "Ambulance not found." });
    }

    const activeEmergency = await Emergency.exists({
      ambulance: item._id,
      status: { $nin: ["Completed", "Cancelled"] },
      driverResponse: "Accepted"
    });

    if (activeEmergency && status !== "Busy") {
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

    const updatedItem = await Ambulance.findOneAndUpdate(
      {
        _id: item._id,
        ...(status !== "Busy" ? { availabilityLocked: { $ne: true } } : {})
      },
      {
        $set: {
          status,
          availabilityLocked: Boolean(activeEmergency)
        }
      },
      { new: true }
    );

    if (!updatedItem) {
      return res.status(409).json({
        message: "This ambulance is locked to an active emergency."
      });
    }

    if (status === "Available") {
      await dispatchWaitingEmergencies();
    } else {
      await releasePendingEmergenciesForDriver(driver);
    }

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

async function createEmergencyForUser(user, body) {
  const {
    requestId,
    emergencyType,
    details,
    location,
    latitude,
    longitude,
    locationAccuracy,
    locationFallback
  } = body;

  if (
    typeof emergencyType !== "string" ||
    !emergencyType.trim() ||
    typeof location !== "string" ||
    !location.trim()
  ) {
    const error = new Error("Emergency type and location are required.");
    error.status = 400;
    throw error;
  }

  const normalizedRequestId = typeof requestId === "string" && requestId.trim()
    ? requestId.trim()
    : `MR-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const existing = await Emergency.findOne({ requestId: normalizedRequestId });
  if (existing) {
    return Emergency.findById(existing._id)
      .populate("ambulance")
      .populate("hospital")
      .populate("patient", "name email phone mobileNumber")
      .populate("assignedDriver", "name email phone profilePhoto");
  }

  const validLatitude = typeof latitude === "number" && Number.isFinite(latitude)
    ? latitude
    : null;
  const validLongitude = typeof longitude === "number" && Number.isFinite(longitude)
    ? longitude
    : null;
  const validAccuracy = typeof locationAccuracy === "number" && Number.isFinite(locationAccuracy)
    ? locationAccuracy
    : null;
  const hasValidCoordinates =
    validLatitude !== null &&
    validLongitude !== null &&
    validLatitude >= -90 &&
    validLatitude <= 90 &&
    validLongitude >= -180 &&
    validLongitude <= 180 &&
    (validAccuracy === null || validAccuracy >= 0);

  if (user.role === "Patient" && !hasValidCoordinates && locationFallback !== true) {
    const error = new Error("Valid patient latitude and longitude are required.");
    error.status = 400;
    throw error;
  }

  const patient = user.role === "Patient"
    ? await User.findById(user.id).select("name email phone mobileNumber")
    : null;

  if (user.role === "Patient" && !patient) {
    const error = new Error("Patient account could not be verified.");
    error.status = 401;
    throw error;
  }

  try {
    const emergency = await Emergency.create({
      requestId: normalizedRequestId,
      requestCode: normalizedRequestId,
      patientName: patient ? patient.name : user.name,
      patientPhone: patient ? (patient.phone || patient.mobileNumber || "") : "",
      patient: patient ? patient._id : null,
      patientEmail: patient ? patient.email : undefined,
      emergencyType: emergencyType.trim(),
      details: typeof details === "string" ? details.trim() : "",
      location: location.trim(),
      ...(hasValidCoordinates
        ? {
          pickupCoordinates: {
            latitude: validLatitude,
            longitude: validLongitude,
            accuracy: validAccuracy
          }
        }
        : {}),
      status: "PENDING",
      requestStatus: "PENDING",
      driverResponse: "Waiting"
    });

    await dispatchEmergencyToNextDriver(emergency._id);

    return Emergency.findById(emergency._id)
      .populate("ambulance")
      .populate("hospital")
      .populate("patient", "name email phone mobileNumber")
      .populate("assignedDriver", "name email phone profilePhoto");
  } catch (error) {
    if (error.code === 11000) {
      const concurrent = await Emergency.findOne({ requestId: normalizedRequestId });
      if (concurrent) {
        return Emergency.findById(concurrent._id)
          .populate("ambulance")
          .populate("hospital")
          .populate("patient", "name email phone mobileNumber")
          .populate("assignedDriver", "name email phone profilePhoto");
      }
    }
    throw error;
  }
}

app.post(
  "/api/emergencies",
  auth,
  allowRoles("Patient", "Admin"),
  async (req, res) => {
    try {
      const result = await createEmergencyForUser(req.user, req.body);
      res.status(201).json(result);
    } catch (error) {
      res.status(error.status || 500).json({ message: error.message });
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
    .populate("patient", "name email phone mobileNumber bloodGroup address city state pinCode")
    .populate("assignedDriver", "name email phone profilePhoto")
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
  "/api/emergencies/:id/admin-edit",
  auth,
  allowRoles("Admin"),
  async (req, res) => {
    const emergency = await Emergency.findById(req.params.id);
    if (!emergency) {
      return res.status(404).json({ message: "Emergency not found." });
    }
    if (
      [
        "Completed",
        "Cancelled",
        "Ambulance Assigned",
        "En Route",
        "At Hospital",
        "ACCEPTED",
        "ASSIGNED"
      ].includes(emergency.status)
    ) {
      return res.status(409).json({ message: "This emergency can no longer be reassigned." });
    }

    const { emergencyType, location, details, assignedDriverId } = req.body;
    if (!emergencyType || !location?.trim()) {
      return res.status(400).json({ message: "Emergency type and location are required." });
    }

    emergency.emergencyType = emergencyType;
    emergency.location = location.trim();
    emergency.details = typeof details === "string" ? details.trim() : "";

    if (assignedDriverId) {
      const driver = await User.findOne({
        _id: assignedDriverId,
        role: "Driver",
        isOnline: true
      });
      if (!driver) {
        return res.status(409).json({ message: "Select an available online driver." });
      }

      const vehicle = await findVehicleForDriver(driver);
      if (!vehicle || vehicle.status !== "Available") {
        return res.status(409).json({ message: "The selected driver has no available ambulance." });
      }

      const hasOtherOffer = await Emergency.exists({
        assignedDriver: driver._id,
        driverResponse: "Pending",
        _id: { $ne: emergency._id }
      });
      if (hasOtherOffer) {
        return res.status(409).json({ message: "This driver already has a pending SOS request." });
      }

      if (emergency.assignedDriver?.toString() !== driver._id.toString()) {
        await User.updateOne(
          { _id: emergency.assignedDriver, pendingEmergency: emergency._id },
          { $set: { pendingEmergency: null } }
        );
      }

      const claimedDriver = await User.findOneAndUpdate(
        { _id: driver._id, role: "Driver", isOnline: true, pendingEmergency: null },
        { $set: { pendingEmergency: emergency._id } },
        { new: true }
      );
      if (!claimedDriver) {
        return res.status(409).json({ message: "The selected driver is no longer available." });
      }

      emergency.assignedDriver = driver._id;
      emergency.driverResponse = "Pending";
      emergency.status = "SENT_TO_DRIVER";
      emergency.requestStatus = "SENT_TO_DRIVER";
      emergency.ambulance = null;
      emergency.offeredDrivers = emergency.offeredDrivers || [];
      if (!emergency.offeredDrivers.some(id => id.toString() === driver._id.toString())) {
        emergency.offeredDrivers.push(driver._id);
      }
    } else if (emergency.assignedDriver) {
      await User.updateOne(
        { _id: emergency.assignedDriver, pendingEmergency: emergency._id },
        { $set: { pendingEmergency: null } }
      );
      emergency.assignedDriver = null;
      emergency.driverResponse = "Waiting";
      emergency.status = "PENDING";
      emergency.requestStatus = "PENDING";
      emergency.ambulance = null;
    }

    await emergency.save();

    if (!assignedDriverId && emergency.driverResponse === "Waiting") {
      await dispatchEmergencyToNextDriver(emergency._id);
    }

    const result = await Emergency.findById(emergency._id)
      .populate("ambulance")
      .populate("patient", "name email phone mobileNumber bloodGroup address city state pinCode")
      .populate("assignedDriver", "name email phone profilePhoto");

    if (result.assignedDriver) {
      sendRealtimeEvent(result.assignedDriver._id, "sos:new-request", {
        emergency: result
      });
    } else {
      sendRealtimeEvent(result.patient, "sos:forwarded", {
        emergency: result
      });
    }

    res.json(result);
  }
);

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
            status: "DISMISSED",
            requestStatus: "DISMISSED"
          },
          $addToSet: {
            offeredDrivers: req.user.id,
            driverResponseHistory: {
              driver: req.user.id,
              action: "Dismissed",
              respondedAt: new Date()
            }
          }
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
      sendRealtimeEvent(rejected.patient, "sos:dismissed", {
        emergency: nextDriverOffer
      });
      sendRealtimeEvent(rejected.patient, "sos:forwarded", {
        emergency: nextDriverOffer
      });
      sendRealtimeEvent(rejected.patient, "sos:status-update", {
        emergency: nextDriverOffer,
        status: nextDriverOffer?.requestStatus || "FORWARDING"
      });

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
      {
        $set: {
          status: "Busy",
          availabilityLocked: true
        }
      },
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
          status: "ACCEPTED",
          requestStatus: "ACCEPTED",
          ambulance: ambulance._id,
          etaMinutes: 12,
          acceptedAt: new Date()
        },
        $push: {
          driverResponseHistory: {
            driver: req.user.id,
            action: "Accepted",
            respondedAt: new Date()
          }
        }
      },
      { new: true }
    );

    if (!accepted) {
      await Ambulance.updateOne(
        { _id: ambulance._id, status: "Busy" },
        {
          $set: {
            status: driver.isOnline ? "Available" : "Offline",
            availabilityLocked: false
          }
        }
      );
      return res.status(409).json({ message: "This SOS is no longer waiting for your response." });
    }

    const assigned = await Emergency.findOneAndUpdate(
      {
        _id: accepted._id,
        driverResponse: "Accepted",
        requestStatus: "ACCEPTED"
      },
      {
        $set: {
          status: "ASSIGNED",
          requestStatus: "ASSIGNED"
        }
      },
      { new: true }
    );

    if (!assigned) {
      await Emergency.updateOne(
        { _id: accepted._id, driverResponse: "Accepted" },
        { $set: { driverResponse: "Rejected", status: "PENDING", requestStatus: "PENDING" } }
      );
      await Ambulance.updateOne(
        { _id: ambulance._id, status: "Busy" },
        {
          $set: {
            status: driver.isOnline ? "Available" : "Offline",
            availabilityLocked: false
          }
        }
      );
      await User.updateOne(
        { _id: driver._id, pendingEmergency: accepted._id },
        { $set: { pendingEmergency: null } }
      );
      await dispatchEmergencyToNextDriver(accepted._id);
      return res.status(409).json({ message: "The SOS assignment could not be completed." });
    }

    await User.updateOne(
      { _id: driver._id, pendingEmergency: accepted._id },
      { $set: { pendingEmergency: null } }
    );

    const result = await Emergency.findById(assigned._id)
      .populate("ambulance")
      .populate("hospital")
      .populate("patient", "name email phone mobileNumber")
      .populate("assignedDriver", "name email phone profilePhoto");

    sendRealtimeEvent(assigned.patient, "sos:accepted", { emergency: result });
    sendRealtimeEvent(assigned.patient, "sos:assigned", { emergency: result });
    sendRealtimeEvent(assigned.patient, "sos:status-update", {
      emergency: result,
      status: "ASSIGNED"
    });
    sendRealtimeEvent(driver._id, "sos:accepted", { emergency: result });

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
        {
          status: driver?.isOnline ? "Available" : "Offline",
          availabilityLocked: false
        }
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
      expireStalePendingEmergencies()
        .then(() => dispatchWaitingEmergencies())
        .catch(error => {
          console.error("Could not expire stale SOS offers:", error.message);
        });
    }, 30000);

    const server = http.createServer(app);
    realtimeServer = new SocketServer(server, {
      cors: {
        origin: corsOrigin,
        methods: ["GET", "POST"]
      }
    });

    realtimeServer.use((socket, next) => {
      try {
        const token = socket.handshake.auth?.token;
        const payload = jwt.verify(token, process.env.JWT_SECRET);
        socket.data.user = payload;
        next();
      } catch {
        next(new Error("Unauthorized"));
      }
    });

    realtimeServer.on("connection", socket => {
      const user = socket.data.user;
      socket.join(`user:${user.id}`);

      socket.on("sos:create", async (payload, acknowledge) => {
        try {
          if (!["Patient", "Admin"].includes(user.role)) {
            const error = new Error("Only patient or admin accounts can create SOS requests.");
            error.status = 403;
            throw error;
          }
          const emergency = await createEmergencyForUser(user, payload || {});
          if (typeof acknowledge === "function") {
            acknowledge({ ok: true, emergency });
          }
        } catch (error) {
          if (typeof acknowledge === "function") {
            acknowledge({
              ok: false,
              message: error.message,
              status: error.status || 500
            });
          }
        }
      });
    });

    server.listen(PORT, "0.0.0.0", () => {
      console.log(`MediRoute running at http://localhost:${PORT}`);
    });
  })
  .catch(error => {
    console.error("Database connection error:", error.message);
  });
