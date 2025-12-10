// niftiweb-retrieve.ts - Client for retrieving NIfTI files

import { mkdir } from 'fs/promises'
import { join } from 'path'

const BASE_URL = process.env.NIFTIWEB_URL || 'http://localhost:3000/niftiweb'
const OUTPUT_DIR = process.env.OUTPUT_DIR || './retrieved'

type RetrieveLevel = 'study' | 'series'
type OutputFormat = 'nifti' | 'metadata' | 'rendered'

interface RetrieveOptions {
    level: RetrieveLevel
    studyUID: string
    seriesUID?: string
    format: OutputFormat
    slice?: number
    plane?: 'axial' | 'coronal' | 'sagittal'
    imageFormat?: 'jpeg' | 'png'
}

function printUsage() {
    console.log('Usage: bun run niftiweb-retrieve.ts <level> <UIDs...> [options]')
    console.log('')
    console.log('Levels:')
    console.log('  study <studyUID>                    - List series in study')
    console.log('  series <studyUID> <seriesUID>       - Retrieve NIfTI file')
    console.log('')
    console.log('Options:')
    console.log('  --format=nifti      - Download as NIfTI file (default)')
    console.log('  --format=metadata   - Get metadata as JSON')
    console.log('  --format=rendered   - Get rendered slice image (series only)')
    console.log('  --slice=<n>         - Slice index for rendered (default: middle)')
    console.log('  --plane=<p>         - Plane for rendered: axial, coronal, sagittal')
    console.log('  --image=jpeg        - Image format for rendered (default: jpeg)')
    console.log('  --image=png         - Image format for rendered')
    console.log('')
    console.log('Environment variables:')
    console.log('  NIFTIWEB_URL - Base URL (default: http://localhost:3000/niftiweb)')
    console.log('  OUTPUT_DIR   - Output directory (default: ./retrieved)')
    console.log('')
    console.log('Examples:')
    console.log('  bun run niftiweb-retrieve.ts study 1.2.3.4.5')
    console.log('  bun run niftiweb-retrieve.ts series 1.2.3.4.5 1.2.3.4.6')
    console.log('  bun run niftiweb-retrieve.ts series 1.2.3 1.2.4 --format=metadata')
    console.log('  bun run niftiweb-retrieve.ts series 1.2.3 1.2.4 --format=rendered --slice=50')
    console.log('  bun run niftiweb-retrieve.ts series 1.2.3 1.2.4 --format=rendered --plane=sagittal')
}

function parseArgs(): RetrieveOptions | null {
    const args = process.argv.slice(2)

    if (args.length === 0 || args[0] === '--help' || args[0] === '-h') {
        printUsage()
        return null
    }

    const level = args[0] as RetrieveLevel

    if (!['study', 'series'].includes(level)) {
        console.error(`Invalid level: ${level}`)
        printUsage()
        return null
    }

    let studyUID: string
    let seriesUID: string | undefined
    let format: OutputFormat = 'nifti'
    let imageFormat: 'jpeg' | 'png' = 'jpeg'
    let slice: number | undefined
    let plane: 'axial' | 'coronal' | 'sagittal' | undefined

    // Parse positional args based on level
    if (level === 'study') {
        if (args.length < 2 || args[1].startsWith('--')) {
            console.error('Error: study level requires studyUID')
            return null
        }
        studyUID = args[1]
    } else {
        if (args.length < 3 || args[1].startsWith('--') || args[2].startsWith('--')) {
            console.error('Error: series level requires studyUID and seriesUID')
            return null
        }
        studyUID = args[1]
        seriesUID = args[2]
    }

    // Parse options
    for (const arg of args) {
        if (arg.startsWith('--format=')) {
            format = arg.slice(9) as OutputFormat
        } else if (arg.startsWith('--image=')) {
            imageFormat = arg.slice(8) as 'jpeg' | 'png'
        } else if (arg.startsWith('--slice=')) {
            slice = parseInt(arg.slice(8), 10)
        } else if (arg.startsWith('--plane=')) {
            plane = arg.slice(8) as 'axial' | 'coronal' | 'sagittal'
        }
    }

    return { level, studyUID, seriesUID, format, imageFormat, slice, plane }
}

async function retrieveStudy(options: RetrieveOptions): Promise<void> {
    const url = `${BASE_URL}/studies/${options.studyUID}`
    console.log(`Retrieving study: ${url}`)

    const response = await fetch(url)

    if (!response.ok) {
        const error = await response.text()
        throw new Error(`HTTP ${response.status}: ${error}`)
    }

    const seriesList = await response.json()
    console.log(`\nStudy contains ${seriesList.length} series:\n`)

    for (const series of seriesList) {
        console.log(`  Series UID:   ${series.seriesUID}`)
        console.log(`  Download URL: ${series.downloadURL}`)
        console.log(`  Filename:     ${series.filename}`)
        console.log('')
    }
}

async function retrieveNifti(options: RetrieveOptions): Promise<void> {
    const url = `${BASE_URL}/studies/${options.studyUID}/series/${options.seriesUID}`
    console.log(`Retrieving NIfTI: ${url}`)

    const response = await fetch(url)

    if (!response.ok) {
        const error = await response.text()
        throw new Error(`HTTP ${response.status}: ${error}`)
    }

    // Get filename from Content-Disposition header
    const disposition = response.headers.get('Content-Disposition')
    let filename = `${options.seriesUID}.nii.gz`
    if (disposition) {
        const match = disposition.match(/filename="([^"]+)"/)
        if (match) {
            filename = match[1]
        }
    }

    await mkdir(OUTPUT_DIR, { recursive: true })
    const filepath = join(OUTPUT_DIR, filename)

    const buffer = await response.arrayBuffer()
    await Bun.write(filepath, buffer)

    console.log(`Saved: ${filepath} (${buffer.byteLength} bytes)`)
}

async function retrieveMetadata(options: RetrieveOptions): Promise<void> {
    let url = `${BASE_URL}/studies/${options.studyUID}`
    if (options.seriesUID) {
        url += `/series/${options.seriesUID}`
    }
    url += '/metadata'

    console.log(`Retrieving metadata: ${url}`)

    const response = await fetch(url)

    if (!response.ok) {
        const error = await response.text()
        throw new Error(`HTTP ${response.status}: ${error}`)
    }

    const metadata = await response.json()
    console.log('\nMetadata:\n')
    console.log(JSON.stringify(metadata, null, 2))
}

async function retrieveRendered(options: RetrieveOptions): Promise<void> {
    if (!options.seriesUID) {
        throw new Error('Rendered output requires series-level retrieval')
    }

    let url = `${BASE_URL}/studies/${options.studyUID}/series/${options.seriesUID}/rendered`

    // Add query parameters
    const params = new URLSearchParams()
    if (options.slice !== undefined) {
        params.set('slice', String(options.slice))
    }
    if (options.plane) {
        params.set('plane', options.plane)
    }
    if (params.toString()) {
        url += `?${params.toString()}`
    }

    const contentType = options.imageFormat === 'png' ? 'image/png' : 'image/jpeg'
    const extension = options.imageFormat === 'png' ? 'png' : 'jpg'

    console.log(`Retrieving rendered image: ${url}`)

    const response = await fetch(url, {
        headers: {
            Accept: contentType
        }
    })

    if (!response.ok) {
        const error = await response.text()
        throw new Error(`HTTP ${response.status}: ${error}`)
    }

    await mkdir(OUTPUT_DIR, { recursive: true })

    let filename = `rendered`
    if (options.plane) {
        filename += `_${options.plane}`
    }
    if (options.slice !== undefined) {
        filename += `_slice${options.slice}`
    }
    filename += `.${extension}`

    const filepath = join(OUTPUT_DIR, filename)

    const buffer = await response.arrayBuffer()
    await Bun.write(filepath, buffer)
    console.log(`Saved: ${filepath} (${buffer.byteLength} bytes)`)
}

async function main() {
    const options = parseArgs()
    if (!options) {
        process.exit(1)
    }

    try {
        if (options.level === 'study' && options.format !== 'metadata') {
            await retrieveStudy(options)
        } else if (options.format === 'metadata') {
            await retrieveMetadata(options)
        } else if (options.format === 'rendered') {
            await retrieveRendered(options)
        } else {
            await retrieveNifti(options)
        }
        console.log('\nDone!')
    } catch (error) {
        console.error('Error:', error)
        process.exit(1)
    }
}

main()
