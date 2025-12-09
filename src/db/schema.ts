// Database schema definitions

export const CREATE_STUDIES_TABLE = `
  CREATE TABLE IF NOT EXISTS studies (
    study_instance_uid TEXT PRIMARY KEY,
    patient_id TEXT,
    patient_name TEXT,
    study_date TEXT,
    study_description TEXT,
    accession_number TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  )
`;

export const CREATE_SERIES_TABLE = `
  CREATE TABLE IF NOT EXISTS series (
    series_instance_uid TEXT PRIMARY KEY,
    study_instance_uid TEXT,
    modality TEXT,
    series_number INTEGER,
    series_description TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (study_instance_uid) REFERENCES studies(study_instance_uid)
  )
`;

export const CREATE_INSTANCES_TABLE = `
  CREATE TABLE IF NOT EXISTS instances (
    sop_instance_uid TEXT PRIMARY KEY,
    series_instance_uid TEXT,
    study_instance_uid TEXT,
    sop_class_uid TEXT,
    instance_number INTEGER,
    transfer_syntax_uid TEXT,
    file_path TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (series_instance_uid) REFERENCES series(series_instance_uid),
    FOREIGN KEY (study_instance_uid) REFERENCES studies(study_instance_uid)
  )
`;

export const CREATE_INDEXES = [
  // Existing indexes
  "CREATE INDEX IF NOT EXISTS idx_instances_study ON instances(study_instance_uid)",
  "CREATE INDEX IF NOT EXISTS idx_instances_series ON instances(series_instance_uid)",
  "CREATE INDEX IF NOT EXISTS idx_series_study ON series(study_instance_uid)",
  "CREATE INDEX IF NOT EXISTS idx_studies_patient ON studies(patient_id)",
  // Additional indexes for QIDO-RS query performance
  "CREATE INDEX IF NOT EXISTS idx_studies_patient_name ON studies(patient_name)",
  "CREATE INDEX IF NOT EXISTS idx_studies_study_date ON studies(study_date)",
  "CREATE INDEX IF NOT EXISTS idx_studies_accession ON studies(accession_number)",
  "CREATE INDEX IF NOT EXISTS idx_series_modality ON series(modality)",
];
