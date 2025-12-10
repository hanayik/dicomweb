// UID generation utilities for NIfTI

// Generate a DICOM-style UID using crypto.randomUUID()
// Format: 2.25.{large integer from UUID}
export function generateUID(): string {
    const uuid = crypto.randomUUID().replace(/-/g, '')
    const bigInt = BigInt('0x' + uuid)
    return `2.25.${bigInt}`
}

// Generate study UID
export function generateStudyUID(): string {
    return generateUID()
}

// Generate series UID
export function generateSeriesUID(): string {
    return generateUID()
}
