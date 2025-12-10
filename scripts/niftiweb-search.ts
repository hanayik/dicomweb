// niftiweb-search.ts - Client for searching NIfTI studies/series

const BASE_URL = process.env.NIFTIWEB_URL || 'http://localhost:3000/niftiweb'

type SearchLevel = 'studies' | 'series'

interface SearchOptions {
    level: SearchLevel
    studyUID?: string
    params: Record<string, string>
}

function printUsage() {
    console.log('Usage: bun run niftiweb-search.ts <level> [options]')
    console.log('')
    console.log('Levels:')
    console.log('  studies                    - Search studies')
    console.log('  series <studyUID>          - Search series in a study')
    console.log('')
    console.log('Options (query parameters):')
    console.log('  --patientId=<value>        - Filter by patient ID')
    console.log('  --patientName=<value>      - Filter by patient name (supports * wildcard)')
    console.log('  --studyDate=<value>        - Filter by study date (YYYYMMDD)')
    console.log('  --modality=<value>         - Filter by modality (MR, CT, etc.)')
    console.log('  --accessionNumber=<value>  - Filter by accession number')
    console.log('  --limit=<n>                - Limit results (default: 100)')
    console.log('  --offset=<n>               - Offset for pagination')
    console.log('')
    console.log('Environment variables:')
    console.log('  NIFTIWEB_URL - Base URL (default: http://localhost:3000/niftiweb)')
    console.log('')
    console.log('Examples:')
    console.log('  bun run niftiweb-search.ts studies')
    console.log('  bun run niftiweb-search.ts studies --patientName=DOE*')
    console.log('  bun run niftiweb-search.ts studies --modality=MR --limit=10')
    console.log('  bun run niftiweb-search.ts series 1.2.3.4.5')
}

function parseArgs(): SearchOptions | null {
    const args = process.argv.slice(2)

    if (args.length === 0 || args[0] === '--help' || args[0] === '-h') {
        printUsage()
        return null
    }

    const level = args[0] as SearchLevel
    const params: Record<string, string> = {}
    let studyUID: string | undefined

    if (!['studies', 'series'].includes(level)) {
        console.error(`Invalid level: ${level}`)
        printUsage()
        return null
    }

    let argIndex = 1

    // Parse positional arguments based on level
    if (level === 'series') {
        if (args.length < 2 || args[1].startsWith('--')) {
            console.error('Error: series level requires a studyUID')
            return null
        }
        studyUID = args[1]
        argIndex = 2
    }

    // Parse query parameters
    for (let i = argIndex; i < args.length; i++) {
        const arg = args[i]
        if (arg.startsWith('--')) {
            const [key, value] = arg.slice(2).split('=')
            if (key && value) {
                params[key] = value
            }
        }
    }

    return { level, studyUID, params }
}

function buildUrl(options: SearchOptions): string {
    let url = BASE_URL

    if (options.level === 'studies') {
        url += '/studies'
    } else if (options.level === 'series') {
        url += `/studies/${options.studyUID}/series`
    }

    const queryParams = new URLSearchParams(options.params)
    if (queryParams.toString()) {
        url += `?${queryParams.toString()}`
    }

    return url
}

// Format study result
function formatStudy(study: any): void {
    console.log('---')
    console.log(`  Study UID:    ${study.studyUID || '-'}`)
    console.log(`  Patient ID:   ${study.patientId || '-'}`)
    console.log(`  Patient Name: ${study.patientName || '-'}`)
    console.log(`  Study Date:   ${study.studyDate || '-'}`)
    console.log(`  Description:  ${study.studyDescription || '-'}`)
    console.log(`  Accession:    ${study.accessionNumber || '-'}`)
    console.log(`  Series Count: ${study.seriesCount ?? '-'}`)
    console.log(`  Retrieve URL: ${study.retrieveURL || '-'}`)
}

// Format series result
function formatSeries(series: any): void {
    console.log('---')
    console.log(`  Series UID:   ${series.seriesUID || '-'}`)
    console.log(`  Modality:     ${series.modality || '-'}`)
    console.log(`  Series #:     ${series.seriesNumber ?? '-'}`)
    console.log(`  Description:  ${series.seriesDescription || '-'}`)
    console.log(
        `  Dimensions:   ${series.dimensions ? `${series.dimensions.x}x${series.dimensions.y}x${series.dimensions.z}${series.dimensions.t ? `x${series.dimensions.t}` : ''}` : '-'}`
    )
    console.log(`  Voxel Size:   ${series.voxelSize ? `${series.voxelSize.x}x${series.voxelSize.y}x${series.voxelSize.z} mm` : '-'}`)
    console.log(`  Datatype:     ${series.datatypeName || '-'} (${series.datatype || '-'})`)
    console.log(`  Compressed:   ${series.isCompressed ? 'yes' : 'no'}`)
    console.log(`  Filename:     ${series.originalFilename || '-'}`)
    console.log(`  Retrieve URL: ${series.retrieveURL || '-'}`)
}

async function main() {
    const options = parseArgs()
    if (!options) {
        process.exit(1)
    }

    const url = buildUrl(options)
    console.log(`Searching: ${url}\n`)

    try {
        const response = await fetch(url)

        if (!response.ok) {
            const error = await response.json()
            console.error(`Error ${response.status}:`, error)
            process.exit(1)
        }

        const results = await response.json()

        if (results.length === 0) {
            console.log('No results found.')
            return
        }

        console.log(`Found ${results.length} result(s):`)

        for (const result of results) {
            if (options.level === 'studies') {
                formatStudy(result)
            } else {
                formatSeries(result)
            }
        }

        console.log('')
    } catch (error) {
        console.error('Request failed:', error)
        process.exit(1)
    }
}

main()
