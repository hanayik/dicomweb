// Database prepared statements and transactions

import type { Database } from 'bun:sqlite'

export interface DicomMetadata {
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

export function createPreparedStatements(db: Database) {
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

    const insertDicomMetadata = db.transaction((metadata: DicomMetadata) => {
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

    return {
        upsertStudy,
        upsertSeries,
        upsertInstance,
        insertDicomMetadata
    }
}
