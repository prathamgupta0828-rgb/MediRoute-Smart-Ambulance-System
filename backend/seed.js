require("dotenv").config();
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");

const User = mongoose.model("User", new mongoose.Schema({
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
  passwordHash: String,
  isOnline: Boolean,
  lastSeenAt: Date,
  pendingEmergency: mongoose.Schema.Types.ObjectId,
  role: String,
  createdAt: Date
}, { timestamps: true }));

const Ambulance = mongoose.model("Ambulance", new mongoose.Schema({
  code: String,
  driverName: String,
  status: String
}));

const Hospital = mongoose.model("Hospital", new mongoose.Schema({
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
    generalBeds: Number,
    icuBeds: Number,
    ventilators: Number,
    bloodUnits: Number
  }
}));

async function seed() {
  const demoPassword = process.env.DEMO_ACCOUNT_PASSWORD;

  if (!demoPassword || demoPassword.length < 8) {
    throw new Error("Set DEMO_ACCOUNT_PASSWORD to a value of at least 8 characters in backend/.env.");
  }

  await mongoose.connect(process.env.MONGODB_URI, {
    dbName: process.env.DB_NAME || "mediroute"
  });

  const passwordHash = await bcrypt.hash(demoPassword, 12);

  const demoUsers = [
    { name: "MediRoute Admin", email: "admin@mediroute.com", role: "Admin", isOnline: false },
    { name: "Demo Patient", email: "patient@mediroute.com", role: "Patient", isOnline: false },
    {
      name: "Aarav Sharma",
      email: "driver@mediroute.com",
      phone: "9876543210",
      firstName: "Aarav",
      middleName: "",
      lastName: "Sharma",
      profilePhoto: "",
      dateOfBirth: new Date("1992-05-15"),
      gender: "Male",
      mobileNumber: "9876543210",
      bloodGroup: "O+",
      address: "Central Zone, Pune",
      city: "Pune",
      state: "Maharashtra",
      pinCode: "411001",
      role: "Driver",
      isOnline: false,
      lastSeenAt: null,
      pendingEmergency: null,
      createdAt: new Date("2026-12-01T00:00:00Z")
    },
    { name: "City Care Hospital", email: "hospital@mediroute.com", role: "Hospital", isOnline: false }
  ];

  await User.bulkWrite(demoUsers.map(user => ({
    updateOne: {
      filter: { email: user.email },
      update: {
        $setOnInsert: { ...user, passwordHash }
      },
      upsert: true
    }
  })));

  const ambulances = [
    { code: "AMB-001", driverName: "Aarav Sharma", status: "Available" },
    { code: "AMB-002", driverName: "Rohan Patil", status: "Available" },
    { code: "AMB-003", driverName: "Neha Joshi", status: "Busy" }
  ];

  await Ambulance.bulkWrite(ambulances.map(ambulance => ({
    updateOne: {
      filter: { code: ambulance.code },
      update: { $setOnInsert: ambulance },
      upsert: true
    }
  })));

  const hospitals = [
    {
      name: "City Care Hospital",
      address: "Central Zone (Demo)",
      doctors: [
        {
          name: "Jeni kansara",
          specialty: "MBBS",
          isAvailable: true,
          days: ["Mon", "Tue", "Wed", "Thu", "Fri"],
          startTime: "09:00",
          endTime: "14:00"
        },
        {
          name: "Kaif Khan",
          specialty: "Psycologist",
          isAvailable: true,
          days: ["Sat", "Sun"],
          startTime: "09:00",
          endTime: "17:00"
        }
      ],
      resources: { generalBeds: 24, icuBeds: 6, ventilators: 3, bloodUnits: 12 }
    },
    {
      name: "LifeLine Multispeciality",
      address: "North Zone (Demo)",
      resources: { generalBeds: 18, icuBeds: 4, ventilators: 2, bloodUnits: 8 }
    },
    {
      name: "Unity Medical Centre",
      address: "South Zone (Demo)",
      resources: { generalBeds: 12, icuBeds: 2, ventilators: 1, bloodUnits: 5 }
    }
  ];

  await Hospital.bulkWrite(hospitals.map(hospital => ({
    updateOne: {
      filter: { name: hospital.name },
      update: { $setOnInsert: hospital },
      upsert: true
    }
  })));

  console.log("MediRoute demo accounts are ready; existing operational data was preserved.");
  await mongoose.disconnect();
}

seed().catch(error => {
  console.error(error);
  process.exit(1);
});
