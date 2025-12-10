// NIfTI database prepared statements and transactions

import type { Database } from 'bun:sqlite'

export interface NiftiStudyMetadata {
    studyUid: string
    patientId?: string
    patientName?: string
    studyDate?: string
    studyDescription?: string
    accessionNumber?: string
}

export interface NiftiSeriesMetadata {
    seriesUid: string
    studyUid: string
    modality?: string
    seriesNumber?: number
    seriesDescription?: string
    dimX: number
    dimY: number
    dimZ: number
    dimT?: number
    pixDimX: number
    pixDimY: number
    pixDimZ: number
    datatype: number
    isCompressed: boolean
    filePath: string
    originalFilename?: string
}

export interface NiftiMetadata extends NiftiStudyMetadata {
    seriesUid: string
    modality?: string
    seriesNumber?: number
    seriesDescription?: string
    dimX: number
    dimY: number
    dimZ: number
    dimT?: number
    pixDimX: number
    pixDimY: number
    pixDimZ: number
    datatype: number
    isCompressed: boolean
    filePath: string
    originalFilename?: string
}

export function createNiftiPreparedStatements(db: Database) {
    const upsertNiftiStudy = db.prepare(`
    INSERT INTO nifti_studies (study_uid, patient_id, patient_name, study_date, study_description, accession_number)
    VALUES ($studyUid, $patientId, $patientName, $studyDate, $studyDescription, $accessionNumber)
    ON CONFLICT(study_uid) DO UPDATE SET
      patient_id = COALESCE(excluded.patient_id, nifti_studies.patient_id),
      patient_name = COALESCE(excluded.patient_name, nifti_studies.patient_name),
      study_date = COALESCE(excluded.study_date, nifti_studies.study_date),
      study_description = COALESCE(excluded.study_description, nifti_studies.study_description),
      accession_number = COALESCE(excluded.accession_number, nifti_studies.accession_number)
  `)

    const upsertNiftiSeries = db.prepare(`
    INSERT INTO nifti_series (
      series_uid, study_uid, modality, series_number, series_description,
      dim_x, dim_y, dim_z, dim_t, pix_dim_x, pix_dim_y, pix_dim_z,
      datatype, is_compressed, file_path, original_filename
    )
    VALUES (
      $seriesUid, $studyUid, $modality, $seriesNumber, $seriesDescription,
      $dimX, $dimY, $dimZ, $dimT, $pixDimX, $pixDimY, $pixDimZ,
      $datatype, $isCompressed, $filePath, $originalFilename
    )
    ON CONFLICT(series_uid) DO UPDATE SET
      modality = COALESCE(excluded.modality, nifti_series.modality),
      series_number = COALESCE(excluded.series_number, nifti_series.series_number),
      series_description = COALESCE(excluded.series_description, nifti_series.series_description),
      dim_x = excluded.dim_x,
      dim_y = excluded.dim_y,
      dim_z = excluded.dim_z,
      dim_t = excluded.dim_t,
      pix_dim_x = excluded.pix_dim_x,
      pix_dim_y = excluded.pix_dim_y,
      pix_dim_z = excluded.pix_dim_z,
      datatype = excluded.datatype,
      is_compressed = excluded.is_compressed,
      file_path = excluded.file_path,
      original_filename = COALESCE(excluded.original_filename, nifti_series.original_filename)
  `)

    const insertNiftiMetadata = db.transaction((metadata: NiftiMetadata) => {
        upsertNiftiStudy.run({
            $studyUid: metadata.studyUid,
            $patientId: metadata.patientId || null,
            $patientName: metadata.patientName || null,
            $studyDate: metadata.studyDate || null,
            $studyDescription: metadata.studyDescription || null,
            $accessionNumber: metadata.accessionNumber || null
        })

        upsertNiftiSeries.run({
            $seriesUid: metadata.seriesUid,
            $studyUid: metadata.studyUid,
            $modality: metadata.modality || null,
            $seriesNumber: metadata.seriesNumber || null,
            $seriesDescription: metadata.seriesDescription || null,
            $dimX: metadata.dimX,
            $dimY: metadata.dimY,
            $dimZ: metadata.dimZ,
            $dimT: metadata.dimT || null,
            $pixDimX: metadata.pixDimX,
            $pixDimY: metadata.pixDimY,
            $pixDimZ: metadata.pixDimZ,
            $datatype: metadata.datatype,
            $isCompressed: metadata.isCompressed ? 1 : 0,
            $filePath: metadata.filePath,
            $originalFilename: metadata.originalFilename || null
        })
    })

    const getNiftiStudyByUid = db.prepare(`
    SELECT * FROM nifti_studies WHERE study_uid = $studyUid
  `)

    const getNiftiSeriesByUid = db.prepare(`
    SELECT * FROM nifti_series WHERE series_uid = $seriesUid
  `)

    const getNiftiSeriesByStudy = db.prepare(`
    SELECT * FROM nifti_series WHERE study_uid = $studyUid ORDER BY series_number
  `)

    const checkNiftiSeriesExists = db.prepare(`
    SELECT 1 FROM nifti_series WHERE series_uid = $seriesUid
  `)

    return {
        upsertNiftiStudy,
        upsertNiftiSeries,
        insertNiftiMetadata,
        getNiftiStudyByUid,
        getNiftiSeriesByUid,
        getNiftiSeriesByStudy,
        checkNiftiSeriesExists
    }
}
