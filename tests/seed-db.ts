// Test database seeding utility
// Seeds the SQLite database with DICOM metadata from test files

import { Database } from 'bun:sqlite'
import dcmjs from 'dcmjs'
import { existsSync, rmSync, unlinkSync } from 'fs'
import { copyFile, mkdir, readdir } from 'fs/promises'
import { join, resolve } from 'path'

const { DicomMessage } = dcmjs.data

// Test database paths - separate from production database
const DB_PATH = 'test.dicom.sqlite'
const STORAGE_PATH = './test-dicom-files'
const NIFTI_STORAGE_PATH = './test-nifti-files'

// DICOM schema
const CREATE_STUDIES_TABLE = `
  CREATE TABLE IF NOT EXISTS studies (
    study_instance_uid TEXT PRIMARY KEY,
    patient_id TEXT,
    patient_name TEXT,
    study_date TEXT,
    study_time TEXT,
    study_description TEXT,
    accession_number TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  )
`

const CREATE_SERIES_TABLE = `
  CREATE TABLE IF NOT EXISTS series (
    series_instance_uid TEXT PRIMARY KEY,
    study_instance_uid TEXT,
    modality TEXT,
    series_number INTEGER,
    series_description TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (study_instance_uid) REFERENCES studies(study_instance_uid)
  )
`

const CREATE_INSTANCES_TABLE = `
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
`

const CREATE_INDEXES = [
    'CREATE INDEX IF NOT EXISTS idx_instances_study ON instances(study_instance_uid)',
    'CREATE INDEX IF NOT EXISTS idx_instances_series ON instances(series_instance_uid)',
    'CREATE INDEX IF NOT EXISTS idx_series_study ON series(study_instance_uid)',
    'CREATE INDEX IF NOT EXISTS idx_studies_patient ON studies(patient_id)',
    'CREATE INDEX IF NOT EXISTS idx_studies_patient_name ON studies(patient_name)',
    'CREATE INDEX IF NOT EXISTS idx_studies_study_date ON studies(study_date)',
    'CREATE INDEX IF NOT EXISTS idx_studies_accession ON studies(accession_number)',
    'CREATE INDEX IF NOT EXISTS idx_series_modality ON series(modality)'
]

// NIfTI schema
const CREATE_NIFTI_STUDIES_TABLE = `
  CREATE TABLE IF NOT EXISTS nifti_studies (
    study_uid TEXT PRIMARY KEY,
    patient_id TEXT,
    patient_name TEXT,
    study_date TEXT,
    study_description TEXT,
    accession_number TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  )
`

const CREATE_NIFTI_SERIES_TABLE = `
  CREATE TABLE IF NOT EXISTS nifti_series (
    series_uid TEXT PRIMARY KEY,
    study_uid TEXT NOT NULL,
    modality TEXT,
    series_number INTEGER,
    series_description TEXT,
    dim_x INTEGER,
    dim_y INTEGER,
    dim_z INTEGER,
    dim_t INTEGER,
    pix_dim_x REAL,
    pix_dim_y REAL,
    pix_dim_z REAL,
    datatype INTEGER,
    is_compressed INTEGER,
    file_path TEXT NOT NULL,
    original_filename TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (study_uid) REFERENCES nifti_studies(study_uid)
  )
`

const CREATE_NIFTI_INDEXES = [
    'CREATE INDEX IF NOT EXISTS idx_nifti_series_study ON nifti_series(study_uid)',
    'CREATE INDEX IF NOT EXISTS idx_nifti_studies_patient ON nifti_studies(patient_id)',
    'CREATE INDEX IF NOT EXISTS idx_nifti_studies_patient_name ON nifti_studies(patient_name)',
    'CREATE INDEX IF NOT EXISTS idx_nifti_studies_study_date ON nifti_studies(study_date)',
    'CREATE INDEX IF NOT EXISTS idx_nifti_series_modality ON nifti_series(modality)'
]

interface DicomMetadata {
    studyUid: string
    seriesUid: string
    sopUid: string
    sopClassUid: string
    patientId?: string
    patientName?: string
    studyDate?: string
    studyTime?: string
    studyDesc?: string
    accession?: string
    modality?: string
    seriesNum?: number
    seriesDesc?: string
    instanceNum?: number
    transferSyntaxUid?: string
    filePath: string
}

// Extract string value from DICOM dataset
function getString(dataset: any, tag: string): string | undefined {
    const element = dataset[tag]
    if (!element || !element.Value || element.Value.length === 0) {
        return undefined
    }
    const value = element.Value[0]
    if (typeof value === 'string') {
        return value
    }
    if (typeof value === 'object' && value.Alphabetic) {
        return value.Alphabetic
    }
    return String(value)
}

// Extract number value from DICOM dataset
function getNumber(dataset: any, tag: string): number | undefined {
    const element = dataset[tag]
    if (!element || !element.Value || element.Value.length === 0) {
        return undefined
    }
    const value = element.Value[0]
    if (typeof value === 'number') {
        return value
    }
    const num = Number(value)
    return isNaN(num) ? undefined : num
}

// Parse DICOM file and extract metadata
async function parseDicomFile(filePath: string): Promise<DicomMetadata | null> {
    try {
        const fileData = await Bun.file(filePath).arrayBuffer()
        const dicomData = DicomMessage.readFile(fileData)
        const dataset = dicomData.dict
        const meta = dicomData.meta

        const studyUid = getString(dataset, '0020000D')
        const seriesUid = getString(dataset, '0020000E')
        const sopUid = getString(dataset, '00080018')
        const sopClassUid = getString(dataset, '00080016') || getString(meta, '00020002')

        if (!studyUid || !seriesUid || !sopUid || !sopClassUid) {
            console.warn(`Missing required UIDs in ${filePath}`)
            return null
        }

        return {
            studyUid,
            seriesUid,
            sopUid,
            sopClassUid,
            patientId: getString(dataset, '00100020'),
            patientName: getString(dataset, '00100010'),
            studyDate: getString(dataset, '00080020'),
            studyTime: getString(dataset, '00080030'),
            studyDesc: getString(dataset, '00081030'),
            accession: getString(dataset, '00080050'),
            modality: getString(dataset, '00080060'),
            seriesNum: getNumber(dataset, '00200011'),
            seriesDesc: getString(dataset, '0008103E'),
            instanceNum: getNumber(dataset, '00200013'),
            transferSyntaxUid: getString(meta, '00020010'),
            filePath: '' // Will be set when copying
        }
    } catch (error) {
        console.error(`Failed to parse DICOM file ${filePath}:`, error)
        return null
    }
}

// Collect all DICOM files from a directory
async function collectDicomFiles(dirPath: string): Promise<string[]> {
    const entries = await readdir(dirPath)
    return entries
        .filter((name) => name.endsWith('.dcm') && !name.startsWith('.'))
        .sort()
        .map((name) => resolve(dirPath, name))
}

// Clean up existing database and storage
function cleanUp() {
    // Delete database files
    if (existsSync(DB_PATH)) {
        unlinkSync(DB_PATH)
    }
    if (existsSync(`${DB_PATH}-shm`)) {
        unlinkSync(`${DB_PATH}-shm`)
    }
    if (existsSync(`${DB_PATH}-wal`)) {
        unlinkSync(`${DB_PATH}-wal`)
    }

    // Delete storage directories
    if (existsSync(STORAGE_PATH)) {
        rmSync(STORAGE_PATH, { recursive: true })
    }
    if (existsSync(NIFTI_STORAGE_PATH)) {
        rmSync(NIFTI_STORAGE_PATH, { recursive: true })
    }
}

// Initialize database with schema
function initializeDatabase(): Database {
    const db = new Database(DB_PATH, { create: true })
    db.run('PRAGMA journal_mode = WAL;')

    // Create DICOM tables
    db.run(CREATE_STUDIES_TABLE)
    db.run(CREATE_SERIES_TABLE)
    db.run(CREATE_INSTANCES_TABLE)
    for (const index of CREATE_INDEXES) {
        db.run(index)
    }

    // Create NIfTI tables
    db.run(CREATE_NIFTI_STUDIES_TABLE)
    db.run(CREATE_NIFTI_SERIES_TABLE)
    for (const index of CREATE_NIFTI_INDEXES) {
        db.run(index)
    }

    return db
}

// Create prepared statements
function createStatements(db: Database) {
    const upsertStudy = db.prepare(`
    INSERT INTO studies (study_instance_uid, patient_id, patient_name, study_date, study_time, study_description, accession_number)
    VALUES ($studyUid, $patientId, $patientName, $studyDate, $studyTime, $studyDesc, $accession)
    ON CONFLICT(study_instance_uid) DO UPDATE SET
      patient_id = excluded.patient_id,
      patient_name = excluded.patient_name
  `)

    const upsertSeries = db.prepare(`
    INSERT INTO series (series_instance_uid, study_instance_uid, modality, series_number, series_description)
    VALUES ($seriesUid, $studyUid, $modality, $seriesNum, $seriesDesc)
    ON CONFLICT(series_instance_uid) DO NOTHING
  `)

    const upsertInstance = db.prepare(`
    INSERT INTO instances (sop_instance_uid, series_instance_uid, study_instance_uid, sop_class_uid, instance_number, transfer_syntax_uid, file_path)
    VALUES ($sopUid, $seriesUid, $studyUid, $sopClassUid, $instanceNum, $transferSyntaxUid, $filePath)
    ON CONFLICT(sop_instance_uid) DO NOTHING
  `)

    const insertMetadata = db.transaction((metadata: DicomMetadata) => {
        upsertStudy.run({
            $studyUid: metadata.studyUid,
            $patientId: metadata.patientId || null,
            $patientName: metadata.patientName || null,
            $studyDate: metadata.studyDate || null,
            $studyTime: metadata.studyTime || null,
            $studyDesc: metadata.studyDesc || null,
            $accession: metadata.accession || null
        })

        upsertSeries.run({
            $seriesUid: metadata.seriesUid,
            $studyUid: metadata.studyUid,
            $modality: metadata.modality || null,
            $seriesNum: metadata.seriesNum || null,
            $seriesDesc: metadata.seriesDesc || null
        })

        upsertInstance.run({
            $sopUid: metadata.sopUid,
            $seriesUid: metadata.seriesUid,
            $studyUid: metadata.studyUid,
            $sopClassUid: metadata.sopClassUid,
            $instanceNum: metadata.instanceNum || null,
            $transferSyntaxUid: metadata.transferSyntaxUid || null,
            $filePath: metadata.filePath
        })
    })

    return { insertMetadata }
}

export interface SeedResult {
    studyUID: string
    seriesUID: string
    instanceUIDs: string[]
    totalInstances: number
}

// Seed database with DICOM files from a directory
export async function seedDicomDatabase(testDataDir: string): Promise<SeedResult> {
    // Clean up and initialize
    cleanUp()
    const db = initializeDatabase()
    const { insertMetadata } = createStatements(db)

    // Collect and parse DICOM files
    const filePaths = await collectDicomFiles(testDataDir)
    console.log(`Found ${filePaths.length} DICOM files to seed`)

    let studyUID = ''
    let seriesUID = ''
    const instanceUIDs: string[] = []

    for (const sourcePath of filePaths) {
        const metadata = await parseDicomFile(sourcePath)
        if (!metadata) continue

        // Create storage directory structure
        const studyDir = join(STORAGE_PATH, metadata.studyUid)
        const seriesDir = join(studyDir, metadata.seriesUid)
        await mkdir(seriesDir, { recursive: true })

        // Copy file to storage location
        const destPath = join(seriesDir, `${metadata.sopUid}.dcm`)
        await copyFile(sourcePath, destPath)

        // Update metadata with storage path
        metadata.filePath = destPath

        // Insert into database
        insertMetadata(metadata)

        // Track UIDs for test assertions
        if (!studyUID) studyUID = metadata.studyUid
        if (!seriesUID) seriesUID = metadata.seriesUid
        instanceUIDs.push(metadata.sopUid)
    }

    db.close()

    console.log(`Seeded database with ${instanceUIDs.length} instances`)
    console.log(`Study UID: ${studyUID}`)
    console.log(`Series UID: ${seriesUID}`)

    return {
        studyUID,
        seriesUID,
        instanceUIDs,
        totalInstances: instanceUIDs.length
    }
}

// Seed NIfTI data by parsing header from file
export async function seedNiftiDatabase(
    niftiFile: string,
    userMetadata: {
        studyUid: string
        seriesUid: string
        patientId?: string
        patientName?: string
        studyDescription?: string
        modality?: string
        seriesDescription?: string
        seriesNumber?: number
    }
): Promise<{ studyUid: string; seriesUid: string }> {
    const db = new Database(DB_PATH)

    // Parse NIfTI header to get dimensions and datatype
    const niftiReader = await import('nifti-reader-js')
    const { gunzipSync } = await import('zlib')

    let fileData = Buffer.from(await Bun.file(niftiFile).arrayBuffer())
    const isCompressed = niftiFile.endsWith('.gz')
    const originalFilename = niftiFile.split('/').pop() || 'unknown.nii'

    if (isCompressed) {
        fileData = Buffer.from(gunzipSync(fileData))
    }

    const arrayBuffer = fileData.buffer.slice(fileData.byteOffset, fileData.byteOffset + fileData.byteLength)

    const header = niftiReader.readHeader(arrayBuffer)
    if (!header) {
        throw new Error('Failed to read NIfTI header')
    }

    // Create storage directory
    const seriesDir = join(NIFTI_STORAGE_PATH, userMetadata.studyUid, userMetadata.seriesUid)
    await mkdir(seriesDir, { recursive: true })

    // Copy file
    const destPath = join(seriesDir, originalFilename)
    await copyFile(niftiFile, destPath)

    // Insert study
    db.run(
        `INSERT INTO nifti_studies (study_uid, patient_id, patient_name, study_description)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(study_uid) DO UPDATE SET
       patient_id = COALESCE(excluded.patient_id, nifti_studies.patient_id),
       patient_name = COALESCE(excluded.patient_name, nifti_studies.patient_name),
       study_description = COALESCE(excluded.study_description, nifti_studies.study_description)`,
        [userMetadata.studyUid, userMetadata.patientId || null, userMetadata.patientName || null, userMetadata.studyDescription || null]
    )

    // Insert series with dimensions from header
    db.run(
        `INSERT INTO nifti_series (
       series_uid, study_uid, modality, series_number, series_description,
       dim_x, dim_y, dim_z, dim_t, pix_dim_x, pix_dim_y, pix_dim_z,
       datatype, is_compressed, file_path, original_filename
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
            userMetadata.seriesUid,
            userMetadata.studyUid,
            userMetadata.modality || null,
            userMetadata.seriesNumber || null,
            userMetadata.seriesDescription || null,
            header.dims[1] || 0,
            header.dims[2] || 0,
            header.dims[3] || 0,
            header.dims[4] || null,
            header.pixDims[1] || 1,
            header.pixDims[2] || 1,
            header.pixDims[3] || 1,
            header.datatypeCode,
            isCompressed ? 1 : 0,
            destPath,
            originalFilename
        ]
    )

    db.close()

    return { studyUid: userMetadata.studyUid, seriesUid: userMetadata.seriesUid }
}

// Export cleanup function and paths for use in tests
export { cleanUp }
export const TEST_DB_PATH = DB_PATH
export const TEST_STORAGE_PATH = STORAGE_PATH
export const TEST_NIFTI_STORAGE_PATH = NIFTI_STORAGE_PATH
