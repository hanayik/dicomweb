// dicomweb-search.ts - QIDO-RS client for searching studies/series/instances

const BASE_URL = process.env.DICOMWEB_URL || 'http://localhost:3000/dicomweb'

type SearchLevel = 'studies' | 'series' | 'instances'

interface SearchOptions {
    level: SearchLevel
    studyUID?: string
    seriesUID?: string
    params: Record<string, string>
}

function printUsage() {
    console.log('Usage: bun run dicomweb-search.ts <level> [options]')
    console.log('')
    console.log('Levels:')
    console.log('  studies                    - Search studies')
    console.log('  series <studyUID>          - Search series in a study')
    console.log('  instances <studyUID> <seriesUID> - Search instances in a series')
    console.log('')
    console.log('Options (query parameters):')
    console.log('  --PatientID=<value>        - Filter by patient ID')
    console.log('  --PatientName=<value>      - Filter by patient name (supports * wildcard)')
    console.log('  --StudyDate=<value>        - Filter by study date (YYYYMMDD)')
    console.log('  --Modality=<value>         - Filter by modality (CT, MR, etc.)')
    console.log('  --AccessionNumber=<value>  - Filter by accession number')
    console.log('  --limit=<n>                - Limit results (default: 100)')
    console.log('  --offset=<n>               - Offset for pagination')
    console.log('')
    console.log('Environment variables:')
    console.log('  DICOMWEB_URL - Base URL (default: http://localhost:3000/dicomweb)')
    console.log('')
    console.log('Examples:')
    console.log('  bun run dicomweb-search.ts studies')
    console.log('  bun run dicomweb-search.ts studies --PatientName=DOE*')
    console.log('  bun run dicomweb-search.ts studies --Modality=CT --limit=10')
    console.log('  bun run dicomweb-search.ts series 1.2.3.4.5')
    console.log('  bun run dicomweb-search.ts instances 1.2.3.4.5 1.2.3.4.6')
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
    let seriesUID: string | undefined

    if (!['studies', 'series', 'instances'].includes(level)) {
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
    } else if (level === 'instances') {
        if (args.length < 3 || args[1].startsWith('--') || args[2].startsWith('--')) {
            console.error('Error: instances level requires studyUID and seriesUID')
            return null
        }
        studyUID = args[1]
        seriesUID = args[2]
        argIndex = 3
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

    return { level, studyUID, seriesUID, params }
}

function buildUrl(options: SearchOptions): string {
    let url = BASE_URL

    if (options.level === 'studies') {
        url += '/studies'
    } else if (options.level === 'series') {
        url += `/studies/${options.studyUID}/series`
    } else if (options.level === 'instances') {
        url += `/studies/${options.studyUID}/series/${options.seriesUID}/instances`
    }

    const queryParams = new URLSearchParams(options.params)
    if (queryParams.toString()) {
        url += `?${queryParams.toString()}`
    }

    return url
}

// Extract value from DICOM JSON element
function getValue(element: any): string {
    if (!element || !element.Value || element.Value.length === 0) {
        return '-'
    }
    const val = element.Value[0]
    if (typeof val === 'object' && val.Alphabetic) {
        return val.Alphabetic
    }
    return String(val)
}

// Format study result
function formatStudy(study: any): void {
    console.log('---')
    console.log(`  Study UID:    ${getValue(study['0020000D'])}`)
    console.log(`  Patient ID:   ${getValue(study['00100020'])}`)
    console.log(`  Patient Name: ${getValue(study['00100010'])}`)
    console.log(`  Study Date:   ${getValue(study['00080020'])}`)
    console.log(`  Description:  ${getValue(study['00081030'])}`)
    console.log(`  Accession:    ${getValue(study['00080050'])}`)
    console.log(`  Series:       ${getValue(study['00201206'])}`)
    console.log(`  Instances:    ${getValue(study['00201208'])}`)
}

// Format series result
function formatSeries(series: any): void {
    console.log('---')
    console.log(`  Series UID:   ${getValue(series['0020000E'])}`)
    console.log(`  Modality:     ${getValue(series['00080060'])}`)
    console.log(`  Series #:     ${getValue(series['00200011'])}`)
    console.log(`  Description:  ${getValue(series['0008103E'])}`)
    console.log(`  Instances:    ${getValue(series['00201209'])}`)
}

// Format instance result
function formatInstance(instance: any): void {
    console.log('---')
    console.log(`  SOP UID:      ${getValue(instance['00080018'])}`)
    console.log(`  SOP Class:    ${getValue(instance['00080016'])}`)
    console.log(`  Instance #:   ${getValue(instance['00200013'])}`)
}

async function main() {
    const options = parseArgs()
    if (!options) {
        process.exit(1)
    }

    const url = buildUrl(options)
    console.log(`Searching: ${url}\n`)

    try {
        const response = await fetch(url, {
            headers: {
                Accept: 'application/dicom+json'
            }
        })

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
            } else if (options.level === 'series') {
                formatSeries(result)
            } else {
                formatInstance(result)
            }
        }

        console.log('')
    } catch (error) {
        console.error('Request failed:', error)
        process.exit(1)
    }
}

main()
