// DICOM JSON Model converter utilities

import { DICOM_TAGS } from '../constants'
import type { DicomJsonDataset, DicomJsonElement, DicomJsonPersonName, InstanceRecord, SeriesRecord, StudyRecord } from '../types'

// Tags that must always be included in QIDO responses (per DICOM PS3.18)
// These identifier fields are required regardless of includefield parameter
const REQUIRED_STUDY_TAGS = new Set(['0020000D']) // StudyInstanceUID
const REQUIRED_SERIES_TAGS = new Set(['0020000E', '0020000D']) // SeriesInstanceUID, StudyInstanceUID
const REQUIRED_INSTANCE_TAGS = new Set(['00080018', '0020000E', '0020000D']) // SOPInstanceUID, SeriesInstanceUID, StudyInstanceUID

// Create a DICOM JSON element with proper VR
export function createElement(vr: string, value: string | number | null | undefined): DicomJsonElement {
    if (value === null || value === undefined) {
        return { vr }
    }

    // Handle different VR types
    switch (vr) {
        case 'PN':
            // PersonName requires special object format
            return {
                vr,
                Value: [parsePersonName(String(value))]
            }

        case 'IS':
        case 'DS':
            // Integer/Decimal strings - convert to number if possible
            const num = Number(value)
            if (!isNaN(num)) {
                return { vr, Value: [num] }
            }
            return { vr, Value: [String(value)] }

        case 'US':
        case 'UL':
        case 'SS':
        case 'SL':
        case 'FL':
        case 'FD':
            // Numeric VRs
            return { vr, Value: [Number(value)] }

        default:
            // String VRs
            return { vr, Value: [String(value)] }
    }
}

// Parse DICOM PersonName format (Family^Given^Middle^Prefix^Suffix)
function parsePersonName(name: string): DicomJsonPersonName {
    return { Alphabetic: name }
}

// Add element to dataset by keyword
function addElement(dataset: DicomJsonDataset, keyword: string, value: string | number | null | undefined): void {
    const tagInfo = DICOM_TAGS[keyword]
    if (tagInfo && value !== null && value !== undefined) {
        dataset[tagInfo.tag] = createElement(tagInfo.vr, value)
    }
}

// Convert study database record to DICOM JSON
export function studyToJson(study: StudyRecord, baseUrl: string): DicomJsonDataset {
    const dataset: DicomJsonDataset = {}

    addElement(dataset, 'PatientID', study.patient_id)
    addElement(dataset, 'PatientName', study.patient_name)
    addElement(dataset, 'StudyInstanceUID', study.study_instance_uid)
    addElement(dataset, 'StudyDate', study.study_date)
    addElement(dataset, 'StudyDescription', study.study_description)
    addElement(dataset, 'AccessionNumber', study.accession_number)

    // Add counts if available
    if (study.series_count !== undefined) {
        addElement(dataset, 'NumberOfStudyRelatedSeries', study.series_count)
    }
    if (study.instance_count !== undefined) {
        addElement(dataset, 'NumberOfStudyRelatedInstances', study.instance_count)
    }

    // Add retrieve URL
    addElement(dataset, 'RetrieveURL', `${baseUrl}/studies/${study.study_instance_uid}`)

    return dataset
}

// Convert series database record to DICOM JSON
export function seriesToJson(series: SeriesRecord, baseUrl: string): DicomJsonDataset {
    const dataset: DicomJsonDataset = {}

    addElement(dataset, 'SeriesInstanceUID', series.series_instance_uid)
    addElement(dataset, 'StudyInstanceUID', series.study_instance_uid)
    addElement(dataset, 'Modality', series.modality)
    addElement(dataset, 'SeriesNumber', series.series_number)
    addElement(dataset, 'SeriesDescription', series.series_description)

    // Add count if available
    if (series.instance_count !== undefined) {
        addElement(dataset, 'NumberOfSeriesRelatedInstances', series.instance_count)
    }

    // Add retrieve URL
    addElement(dataset, 'RetrieveURL', `${baseUrl}/studies/${series.study_instance_uid}/series/${series.series_instance_uid}`)

    return dataset
}

// Convert instance database record to DICOM JSON
export function instanceToJson(instance: InstanceRecord, baseUrl: string): DicomJsonDataset {
    const dataset: DicomJsonDataset = {}

    addElement(dataset, 'SOPInstanceUID', instance.sop_instance_uid)
    addElement(dataset, 'SOPClassUID', instance.sop_class_uid)
    addElement(dataset, 'SeriesInstanceUID', instance.series_instance_uid)
    addElement(dataset, 'StudyInstanceUID', instance.study_instance_uid)
    addElement(dataset, 'InstanceNumber', instance.instance_number)
    addElement(dataset, 'TransferSyntaxUID', instance.transfer_syntax_uid)

    // Add retrieve URL
    addElement(dataset, 'RetrieveURL', `${baseUrl}/studies/${instance.study_instance_uid}/series/${instance.series_instance_uid}/instances/${instance.sop_instance_uid}`)

    return dataset
}

// Filter dataset to only include requested fields
// Always preserves required identifier tags per resource type (DICOM PS3.18)
export function filterFields(
    dataset: DicomJsonDataset,
    includeFields: string[] | undefined,
    resourceType: 'study' | 'series' | 'instance' = 'study'
): DicomJsonDataset {
    if (!includeFields || includeFields.length === 0) {
        return dataset
    }

    // Get required tags for this resource type
    const requiredTags =
        resourceType === 'instance'
            ? REQUIRED_INSTANCE_TAGS
            : resourceType === 'series'
              ? REQUIRED_SERIES_TAGS
              : REQUIRED_STUDY_TAGS

    // Convert keywords to tags
    const requestedTags = new Set<string>()
    for (const field of includeFields) {
        // Check if it's already a tag (8 hex chars)
        if (/^[0-9A-Fa-f]{8}$/.test(field)) {
            requestedTags.add(field.toUpperCase())
        } else if (field === 'all') {
            // "all" means include everything
            return dataset
        } else {
            // It's a keyword, look up the tag
            const tagInfo = DICOM_TAGS[field]
            if (tagInfo) {
                requestedTags.add(tagInfo.tag)
            }
        }
    }

    // Filter to only requested tags, but always include required identifier tags
    const filtered: DicomJsonDataset = {}
    for (const [tag, element] of Object.entries(dataset)) {
        if (requestedTags.has(tag) || requiredTags.has(tag)) {
            filtered[tag] = element
        }
    }
    return filtered
}

// Create STOW response dataset
export function createStowResponseDataset(
    retrieveUrl: string,
    successInstances: Array<{ sopClassUID: string; sopInstanceUID: string; retrieveURL: string }>,
    failedInstances: Array<{ sopClassUID: string; sopInstanceUID: string; failureReason: number }>
): DicomJsonDataset {
    const dataset: DicomJsonDataset = {}

    // Add retrieve URL for the study
    addElement(dataset, 'RetrieveURL', retrieveUrl)

    // Add ReferencedSOPSequence for successful instances
    if (successInstances.length > 0) {
        const successSeq: DicomJsonDataset[] = successInstances.map((inst) => {
            const item: DicomJsonDataset = {}
            addElement(item, 'ReferencedSOPClassUID', inst.sopClassUID)
            addElement(item, 'ReferencedSOPInstanceUID', inst.sopInstanceUID)
            addElement(item, 'RetrieveURL', inst.retrieveURL)
            return item
        })

        dataset[DICOM_TAGS.ReferencedSOPSequence.tag] = {
            vr: 'SQ',
            Value: successSeq
        }
    }

    // Add FailedSOPSequence for failed instances
    if (failedInstances.length > 0) {
        const failedSeq: DicomJsonDataset[] = failedInstances.map((inst) => {
            const item: DicomJsonDataset = {}
            addElement(item, 'ReferencedSOPClassUID', inst.sopClassUID)
            addElement(item, 'ReferencedSOPInstanceUID', inst.sopInstanceUID)
            addElement(item, 'FailureReason', inst.failureReason)
            return item
        })

        dataset[DICOM_TAGS.FailedSOPSequence.tag] = {
            vr: 'SQ',
            Value: failedSeq
        }
    }

    return dataset
}
