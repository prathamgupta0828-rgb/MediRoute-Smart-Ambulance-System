const mongoose = require("mongoose");

const HospitalSchema = new mongoose.Schema({
  name: String,
  beds: Number,
  icuBeds: Number
});

const Hospital = mongoose.model("Hospital", HospitalSchema);