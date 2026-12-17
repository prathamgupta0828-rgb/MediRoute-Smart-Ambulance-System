require("dotenv").config();

const mongoose = require("mongoose");

const sourceUri = process.env.SOURCE_MONGODB_URI;
const targetUri = process.env.TARGET_MONGODB_URI;
const sourceDbName = process.env.SOURCE_DB_NAME || "mediroute";
const targetDbName = process.env.TARGET_DB_NAME || "mediroute";

if (!sourceUri) {
  throw new Error(
    "Set SOURCE_MONGODB_URI to the local MongoDB URI that contains the demo hospitals."
  );
}

if (!targetUri) {
  throw new Error(
    "Set TARGET_MONGODB_URI to the production MongoDB Atlas URI."
  );
}

function doctorKey(doctor) {
  return `${String(doctor.name || "").trim().toLowerCase()}|${String(doctor.specialty || "").trim().toLowerCase()}`;
}

function withoutMongoIds(document) {
  const { _id, __v, ...record } = document;
  return {
    ...record,
    doctors: Array.isArray(record.doctors)
      ? record.doctors.map(({ _id: doctorId, ...doctor }) => doctor)
      : []
  };
}

async function syncHospitals() {
  const source = await mongoose.createConnection(sourceUri, {
    dbName: sourceDbName
  }).asPromise();
  const target = await mongoose.createConnection(targetUri, {
    dbName: targetDbName
  }).asPromise();

  try {
    const sourceHospitals = await source.db.collection("hospitals").find().toArray();
    const targetHospitals = target.db.collection("hospitals");
    let inserted = 0;
    let merged = 0;
    let unchanged = 0;

    for (const sourceHospital of sourceHospitals) {
      if (!sourceHospital.name) continue;

      const existing = await targetHospitals.findOne({ name: sourceHospital.name });

      if (!existing) {
        await targetHospitals.insertOne(withoutMongoIds(sourceHospital));
        inserted += 1;
        continue;
      }

      const update = {};
      const existingResources = existing.resources || {};
      const sourceResources = sourceHospital.resources || {};
      const resourceFields = ["generalBeds", "icuBeds", "ventilators", "bloodUnits"];

      for (const field of resourceFields) {
        if (
          existingResources[field] === undefined &&
          sourceResources[field] !== undefined
        ) {
          update[`resources.${field}`] = sourceResources[field];
        }
      }

      if (!existing.address && sourceHospital.address) {
        update.address = sourceHospital.address;
      }

      const existingDoctors = Array.isArray(existing.doctors) ? existing.doctors : [];
      const existingKeys = new Set(existingDoctors.map(doctorKey));
      const missingDoctors = (sourceHospital.doctors || [])
        .filter(doctor => !existingKeys.has(doctorKey(doctor)))
        .map(({ _id, ...doctor }) => doctor);

      if (missingDoctors.length > 0) {
        update.doctors = [...existingDoctors, ...missingDoctors];
      }

      if (Object.keys(update).length > 0) {
        await targetHospitals.updateOne(
          { _id: existing._id },
          { $set: update }
        );
        merged += 1;
      } else {
        unchanged += 1;
      }
    }

    console.log(
      `Hospital sync complete: ${inserted} inserted, ${merged} merged, ${unchanged} unchanged.`
    );
  } finally {
    await source.close();
    await target.close();
  }
}

syncHospitals().catch(error => {
  console.error("Hospital sync failed:", error.message);
  process.exitCode = 1;
});
