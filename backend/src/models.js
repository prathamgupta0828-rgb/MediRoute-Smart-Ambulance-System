const mongoose = require("mongoose");

const HospitalSchema = new mongoose.Schema({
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

const Hospital = mongoose.model("Hospital", HospitalSchema);