// DICOM server initialization

import { AE_TITLE, DICOM_PORT, STORAGE_PATH } from '../config'
import { DicomScp } from './scp'

const dcmjsDimse = require('dcmjs-dimse')
const { Server, Transcoding } = dcmjsDimse

export async function initializeDicomServer() {
    // Ensure storage directory exists
    await Bun.$`mkdir -p ${STORAGE_PATH}`

    // Initialize transcoding for compressed transfer syntaxes
    console.log('Initializing transcoding codecs...')
    await Transcoding.initializeAsync()
    console.log('Transcoding codecs initialized')

    // Start DICOM server
    const dicomServer = new Server(DicomScp)
    dicomServer.on('networkError', (e: Error) => {
        console.error('DICOM network error:', e)
    })
    dicomServer.listen(DICOM_PORT)
    console.log(`DICOM SCP (AE Title: ${AE_TITLE}) listening on port ${DICOM_PORT}`)

    return dicomServer
}
