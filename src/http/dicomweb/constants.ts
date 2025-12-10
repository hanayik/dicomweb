// DICOMweb constants - DICOM tags and content types

// DICOM tag keyword to hex mapping (most commonly used in DICOMweb)
export const DICOM_TAGS: Record<string, { tag: string; vr: string }> = {
    // Patient module
    PatientID: { tag: '00100020', vr: 'LO' },
    PatientName: { tag: '00100010', vr: 'PN' },
    PatientBirthDate: { tag: '00100030', vr: 'DA' },
    PatientSex: { tag: '00100040', vr: 'CS' },

    // Study module
    StudyInstanceUID: { tag: '0020000D', vr: 'UI' },
    StudyDate: { tag: '00080020', vr: 'DA' },
    StudyTime: { tag: '00080030', vr: 'TM' },
    StudyDescription: { tag: '00081030', vr: 'LO' },
    AccessionNumber: { tag: '00080050', vr: 'SH' },
    ReferringPhysicianName: { tag: '00080090', vr: 'PN' },
    StudyID: { tag: '00200010', vr: 'SH' },
    ModalitiesInStudy: { tag: '00080061', vr: 'CS' },

    // Series module
    SeriesInstanceUID: { tag: '0020000E', vr: 'UI' },
    Modality: { tag: '00080060', vr: 'CS' },
    SeriesNumber: { tag: '00200011', vr: 'IS' },
    SeriesDescription: { tag: '0008103E', vr: 'LO' },
    SeriesDate: { tag: '00080021', vr: 'DA' },
    SeriesTime: { tag: '00080031', vr: 'TM' },
    BodyPartExamined: { tag: '00180015', vr: 'CS' },

    // Instance module
    SOPInstanceUID: { tag: '00080018', vr: 'UI' },
    SOPClassUID: { tag: '00080016', vr: 'UI' },
    InstanceNumber: { tag: '00200013', vr: 'IS' },
    ContentDate: { tag: '00080023', vr: 'DA' },
    ContentTime: { tag: '00080033', vr: 'TM' },
    TransferSyntaxUID: { tag: '00020010', vr: 'UI' },

    // Count attributes
    NumberOfStudyRelatedSeries: { tag: '00201206', vr: 'IS' },
    NumberOfStudyRelatedInstances: { tag: '00201208', vr: 'IS' },
    NumberOfSeriesRelatedInstances: { tag: '00201209', vr: 'IS' },

    // Retrieve URL
    RetrieveURL: { tag: '00081190', vr: 'UR' },

    // STOW response attributes
    ReferencedSOPClassUID: { tag: '00081150', vr: 'UI' },
    ReferencedSOPInstanceUID: { tag: '00081155', vr: 'UI' },
    ReferencedSOPSequence: { tag: '00081199', vr: 'SQ' },
    FailedSOPSequence: { tag: '00081198', vr: 'SQ' },
    FailureReason: { tag: '00081197', vr: 'US' }
}

// Reverse mapping: hex tag to keyword
export const TAG_TO_KEYWORD: Record<string, string> = Object.fromEntries(Object.entries(DICOM_TAGS).map(([keyword, { tag }]) => [tag, keyword]))

// Content type constants
export const CONTENT_TYPES = {
    DICOM_JSON: 'application/dicom+json',
    DICOM: 'application/dicom',
    MULTIPART_DICOM: 'multipart/related; type="application/dicom"',
    MULTIPART_JSON: 'multipart/related; type="application/dicom+json"',
    JPEG: 'image/jpeg',
    PNG: 'image/png'
} as const

// Default pagination limits
export const DEFAULT_LIMIT = 100
export const MAX_LIMIT = 1000

// Default rendered image quality
export const DEFAULT_JPEG_QUALITY = 90

// QIDO searchable fields mapping (query param -> db column)
export const QIDO_STUDY_FIELDS: Record<string, string> = {
    PatientID: 'patient_id',
    PatientName: 'patient_name',
    StudyDate: 'study_date',
    StudyDescription: 'study_description',
    AccessionNumber: 'accession_number',
    StudyInstanceUID: 'study_instance_uid'
}

export const QIDO_SERIES_FIELDS: Record<string, string> = {
    Modality: 'modality',
    SeriesNumber: 'series_number',
    SeriesDescription: 'series_description',
    SeriesInstanceUID: 'series_instance_uid'
}

export const QIDO_INSTANCE_FIELDS: Record<string, string> = {
    SOPClassUID: 'sop_class_uid',
    SOPInstanceUID: 'sop_instance_uid',
    InstanceNumber: 'instance_number'
}

// STOW failure reason codes
export const FAILURE_REASONS = {
    PROCESSING_FAILURE: 0x0110,
    DUPLICATE_SOP_INSTANCE: 0x0111,
    INVALID_ATTRIBUTE_VALUE: 0x0106,
    MISSING_ATTRIBUTE: 0x0120,
    NO_SUCH_ATTRIBUTE: 0x0105,
    CANNOT_UNDERSTAND: 0xc000
} as const
