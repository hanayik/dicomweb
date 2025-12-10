// niftiweb-store.ts - Client for storing NIfTI files via HTTP

import { readdir, stat } from 'fs/promises'
import { basename, extname, join, resolve } from 'path'

const BASE_URL = process.env.NIFTIWEB_URL || 'http://localhost:3000/niftiweb'

interface StoreOptions {
    files: string[]
    studyUID?: string
    patientId?: string
    patientName?: string
    studyDate?: string
    studyDescription?: string
    modality?: string
    seriesDescription?: string
}

function printUsage() {
    console.log('Usage: bun run niftiweb-store.ts <file1.nii> [file2.nii.gz] [directory] ... [options]')
    console.log('')
    console.log('Options:')
    console.log('  --study=<studyUID>          - Store to specific study')
    console.log('  --patientId=<value>         - Patient ID')
    console.log('  --patientName=<value>       - Patient name')
    console.log('  --studyDate=<value>         - Study date (YYYYMMDD)')
    console.log('  --studyDescription=<value>  - Study description')
    console.log('  --modality=<value>          - Modality (MR, CT, etc.)')
    console.log('  --seriesDescription=<value> - Series description')
    console.log('')
    console.log('Environment variables:')
    console.log('  NIFTIWEB_URL - Base URL (default: http://localhost:3000/niftiweb)')
    console.log('')
    console.log('Examples:')
    console.log('  bun run niftiweb-store.ts ./brain.nii.gz')
    console.log('  bun run niftiweb-store.ts ./nifti-folder/')
    console.log('  bun run niftiweb-store.ts ./brain.nii.gz --patientId=123 --patientName=DOE^JOHN')
    console.log('  bun run niftiweb-store.ts ./brain.nii.gz --study=1.2.3.4.5')
}

// Recursively collect NIfTI files
async function collectNiftiFiles(inputPaths: string[]): Promise<string[]> {
    const files: string[] = []

    for (const inputPath of inputPaths) {
        const resolvedPath = resolve(inputPath)

        try {
            const stats = await stat(resolvedPath)

            if (stats.isDirectory()) {
                const entries = await readdir(resolvedPath, { withFileTypes: true })
                const subPaths = entries.map((entry) => join(resolvedPath, entry.name))
                files.push(...(await collectNiftiFiles(subPaths)))
            } else if (stats.isFile()) {
                const baseName = basename(resolvedPath)
                if (baseName.startsWith('.')) continue

                // Check for NIfTI extensions
                if (resolvedPath.endsWith('.nii') || resolvedPath.endsWith('.nii.gz')) {
                    files.push(resolvedPath)
                }
            }
        } catch (error) {
            console.warn(`Warning: Cannot access ${resolvedPath}`)
        }
    }

    return files
}

function parseArgs(): StoreOptions | null {
    const args = process.argv.slice(2)

    if (args.length === 0 || args[0] === '--help' || args[0] === '-h') {
        printUsage()
        return null
    }

    const files: string[] = []
    let studyUID: string | undefined
    let patientId: string | undefined
    let patientName: string | undefined
    let studyDate: string | undefined
    let studyDescription: string | undefined
    let modality: string | undefined
    let seriesDescription: string | undefined

    for (const arg of args) {
        if (arg.startsWith('--study=')) {
            studyUID = arg.slice(8)
        } else if (arg.startsWith('--patientId=')) {
            patientId = arg.slice(12)
        } else if (arg.startsWith('--patientName=')) {
            patientName = arg.slice(14)
        } else if (arg.startsWith('--studyDate=')) {
            studyDate = arg.slice(12)
        } else if (arg.startsWith('--studyDescription=')) {
            studyDescription = arg.slice(19)
        } else if (arg.startsWith('--modality=')) {
            modality = arg.slice(11)
        } else if (arg.startsWith('--seriesDescription=')) {
            seriesDescription = arg.slice(20)
        } else if (!arg.startsWith('--')) {
            files.push(arg)
        }
    }

    if (files.length === 0) {
        console.error('Error: No files specified')
        printUsage()
        return null
    }

    return {
        files,
        studyUID,
        patientId,
        patientName,
        studyDate,
        studyDescription,
        modality,
        seriesDescription
    }
}

async function storeFile(filePath: string, options: StoreOptions): Promise<boolean> {
    const filename = basename(filePath)
    console.log(`\nStoring: ${filename}`)

    // Build URL
    let url = `${BASE_URL}/studies`
    if (options.studyUID) {
        url += `/${options.studyUID}`
    }

    // Create form data
    const formData = new FormData()

    // Add file
    const fileData = await Bun.file(filePath).arrayBuffer()
    const blob = new Blob([fileData], { type: 'application/octet-stream' })
    formData.append('file', blob, filename)

    // Add metadata fields
    if (options.patientId) formData.append('patientId', options.patientId)
    if (options.patientName) formData.append('patientName', options.patientName)
    if (options.studyDate) formData.append('studyDate', options.studyDate)
    if (options.studyDescription) formData.append('studyDescription', options.studyDescription)
    if (options.modality) formData.append('modality', options.modality)
    if (options.seriesDescription) formData.append('seriesDescription', options.seriesDescription)

    try {
        const response = await fetch(url, {
            method: 'POST',
            body: formData
        })

        const result = await response.json()

        if (response.ok && result.status === 'success') {
            console.log(`  Status:      Success`)
            console.log(`  Study UID:   ${result.studyUID}`)
            console.log(`  Series UID:  ${result.seriesUID}`)
            console.log(`  Retrieve:    ${result.retrieveURL}`)
            return true
        } else {
            console.log(`  Status:      Failed`)
            console.log(`  Error:       ${result.error?.message || 'Unknown error'}`)
            return false
        }
    } catch (error: any) {
        console.log(`  Status:      Failed`)
        console.log(`  Error:       ${error.message}`)
        return false
    }
}

async function main() {
    const options = parseArgs()
    if (!options) {
        process.exit(1)
    }

    const files = await collectNiftiFiles(options.files)

    if (files.length === 0) {
        console.error('No NIfTI files found.')
        process.exit(1)
    }

    console.log(`Found ${files.length} NIfTI file(s) to store.`)

    if (options.studyUID) {
        console.log(`Storing to study: ${options.studyUID}`)
    }

    let successCount = 0
    let failCount = 0

    for (const file of files) {
        const success = await storeFile(file, options)
        if (success) {
            successCount++
        } else {
            failCount++
        }
    }

    console.log(`\n--- Summary ---`)
    console.log(`Stored: ${successCount}`)
    console.log(`Failed: ${failCount}`)

    process.exit(failCount > 0 ? 1 : 0)
}

main()
