// Database setup and initialization

import { Database } from "bun:sqlite";
import { unlinkSync, existsSync } from "fs";
import { DB_PATH } from "../config";
import {
  CREATE_STUDIES_TABLE,
  CREATE_SERIES_TABLE,
  CREATE_INSTANCES_TABLE,
  CREATE_INDEXES,
  CREATE_NIFTI_STUDIES_TABLE,
  CREATE_NIFTI_SERIES_TABLE,
  CREATE_NIFTI_INDEXES,
} from "./schema";
import { createPreparedStatements } from "./queries";
import { createNiftiPreparedStatements } from "./nifti-queries";

// Check if we should preserve existing database (for testing with pre-seeded data)
const preserveDb = process.env.PRESERVE_DB === "true";

// Delete existing database file to start fresh each time (unless PRESERVE_DB is set)
if (!preserveDb && existsSync(DB_PATH)) {
  unlinkSync(DB_PATH);
  // Also remove WAL files if they exist
  if (existsSync(`${DB_PATH}-shm`)) unlinkSync(`${DB_PATH}-shm`);
  if (existsSync(`${DB_PATH}-wal`)) unlinkSync(`${DB_PATH}-wal`);
  console.log("Deleted existing database file");
} else if (preserveDb && existsSync(DB_PATH)) {
  console.log("Preserving existing database (PRESERVE_DB=true)");
}

// Create database
export const db = new Database(DB_PATH, { create: true });

// Enable WAL mode for better performance
db.run("PRAGMA journal_mode = WAL;");

// Create tables
db.run(CREATE_STUDIES_TABLE);
db.run(CREATE_SERIES_TABLE);
db.run(CREATE_INSTANCES_TABLE);

// Create indexes
for (const index of CREATE_INDEXES) {
  db.run(index);
}

// Create NIfTI tables
db.run(CREATE_NIFTI_STUDIES_TABLE);
db.run(CREATE_NIFTI_SERIES_TABLE);

// Create NIfTI indexes
for (const index of CREATE_NIFTI_INDEXES) {
  db.run(index);
}

// Export prepared statements
export const preparedStatements = createPreparedStatements(db);
export const { insertDicomMetadata } = preparedStatements;

// Export NIfTI prepared statements
export const niftiPreparedStatements = createNiftiPreparedStatements(db);
export const { insertNiftiMetadata } = niftiPreparedStatements;

export type { DicomMetadata } from "./queries";
export type { NiftiMetadata, NiftiStudyMetadata, NiftiSeriesMetadata } from "./nifti-queries";
