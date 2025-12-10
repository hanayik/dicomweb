// DICOM SCP (Service Class Provider) implementation

import { STORAGE_PATH } from '../config'
import { insertDicomMetadata } from '../db'
import { ACCEPTED_ABSTRACT_SYNTAXES, SUPPORTED_TRANSFER_SYNTAXES } from './constants'
import { safeGetInt, safeGetString } from './helpers'

const dcmjsDimse = require('dcmjs-dimse')
const { Scp } = dcmjsDimse
const { CEchoResponse, CStoreResponse } = dcmjsDimse.responses
const { Status, PresentationContextResult } = dcmjsDimse.constants

export class DicomScp extends Scp {
    association: any

    constructor(socket: any, opts: any) {
        super(socket, opts)
        this.association = undefined
    }

    // Handle incoming association requests
    associationRequested(association: any) {
        this.association = association
        const callingAet = association.getCallingAeTitle()
        const calledAet = association.getCalledAeTitle()

        console.log(`Association requested: ${callingAet} -> ${calledAet}`)

        // Optional: Reject unknown calling AE titles
        // Uncomment and customize for production
        // const ALLOWED_AE_TITLES = ['STORESCU', 'PACS', 'SCANNER'];
        // if (!ALLOWED_AE_TITLES.includes(callingAet)) {
        //   console.log(`Rejected unknown AE title: ${callingAet}`);
        //   this.sendAssociationReject(
        //     RejectResult.Permanent,
        //     RejectSource.ServiceUser,
        //     RejectReason.CallingAeNotRecognized
        //   );
        //   return;
        // }

        // Set max PDU length
        this.association.setMaxPduLength(65536)

        // Accept presentation contexts
        const contexts = association.getPresentationContexts()
        contexts.forEach((c: any) => {
            const context = association.getPresentationContext(c.id)
            const abstractSyntax = context.getAbstractSyntaxUid()

            console.log(`  Context ${c.id}: Abstract Syntax = ${abstractSyntax}`)

            if (ACCEPTED_ABSTRACT_SYNTAXES.includes(abstractSyntax)) {
                const transferSyntaxes = context.getTransferSyntaxUids()
                console.log(`    Proposed Transfer Syntaxes: ${JSON.stringify(transferSyntaxes)}`)

                let accepted = false
                for (const ts of transferSyntaxes) {
                    const isSupported = SUPPORTED_TRANSFER_SYNTAXES.includes(ts)
                    console.log(`    Checking TS ${ts}: supported=${isSupported}`)
                    if (isSupported) {
                        context.setResult(PresentationContextResult.Accept, ts)
                        console.log(`    Accepted with TS: ${ts}`)
                        accepted = true
                        break
                    }
                }

                if (!accepted) {
                    console.log(`    Rejected: No supported transfer syntax`)
                    context.setResult(PresentationContextResult.RejectTransferSyntaxesNotSupported)
                }
            } else {
                console.log(`    Rejected: Abstract syntax not supported`)
                context.setResult(PresentationContextResult.RejectAbstractSyntaxNotSupported)
            }
        })

        this.sendAssociationAccept()
        console.log('Association accepted')
    }

    // Handle C-ECHO requests
    cEchoRequest(request: any, callback: (response: any) => void) {
        console.log('C-ECHO request received')

        const response = CEchoResponse.fromRequest(request)
        response.setStatus(Status.Success)
        callback(response)
    }

    // Handle C-STORE requests
    cStoreRequest(request: any, callback: (response: any) => void) {
        const dataset = request.getDataset()

        // Extract DICOM UIDs (ensure they are strings)
        const studyUid = String(dataset.getElement('StudyInstanceUID') || '')
        const seriesUid = String(dataset.getElement('SeriesInstanceUID') || '')
        const sopUid = String(dataset.getElement('SOPInstanceUID') || '')
        const sopClassUid = String(dataset.getElement('SOPClassUID') || '')
        const transferSyntaxUid = dataset.getTransferSyntaxUid?.() || 'unknown'

        console.log(`C-STORE request: SOP Instance UID = ${sopUid}`)
        console.log(`  Transfer Syntax: ${transferSyntaxUid}`)

        // Build file path: /storage/studyUid/seriesUid/sopUid.dcm
        const studyDir = `${STORAGE_PATH}/${studyUid}`
        const seriesDir = `${studyDir}/${seriesUid}`
        const filePath = `${seriesDir}/${sopUid}.dcm`

        try {
            // Create directories synchronously
            Bun.spawnSync(['mkdir', '-p', seriesDir])

            // Save DICOM file to disk using the dataset's toFile method
            dataset.toFile(filePath)

            // Extract metadata for database
            const metadata = {
                studyUid,
                seriesUid,
                sopUid,
                sopClassUid,
                patientId: safeGetString(dataset, 'PatientID'),
                patientName: safeGetString(dataset, 'PatientName'),
                studyDate: safeGetString(dataset, 'StudyDate'),
                studyTime: safeGetString(dataset, 'StudyTime'),
                studyDesc: safeGetString(dataset, 'StudyDescription'),
                accession: safeGetString(dataset, 'AccessionNumber'),
                modality: safeGetString(dataset, 'Modality'),
                seriesNum: safeGetInt(dataset, 'SeriesNumber'),
                seriesDesc: safeGetString(dataset, 'SeriesDescription'),
                instanceNum: safeGetInt(dataset, 'InstanceNumber'),
                transferSyntaxUid,
                filePath
            }

            // Insert into database
            insertDicomMetadata(metadata)

            console.log(`  Stored: ${filePath}`)

            const response = CStoreResponse.fromRequest(request)
            response.setStatus(Status.Success)
            callback(response)
        } catch (error) {
            console.error('Error storing DICOM:', error)

            const response = CStoreResponse.fromRequest(request)
            response.setStatus(Status.ProcessingFailure)
            callback(response)
        }
    }

    // Handle association release
    associationReleaseRequested() {
        console.log('Association released')
        this.sendAssociationReleaseResponse()
    }

    // Handle association abort
    abort(source: number, reason: number) {
        console.log(`Association aborted (source: ${source}, reason: ${reason})`)
    }
}
