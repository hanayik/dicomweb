// DICOM transfer syntaxes and SOP classes

const dcmjsDimse = require('dcmjs-dimse')
const { TransferSyntax, SopClass, StorageClass } = dcmjsDimse.constants

// Supported transfer syntaxes
export const SUPPORTED_TRANSFER_SYNTAXES = [
    // Uncompressed
    TransferSyntax.ImplicitVRLittleEndian,
    TransferSyntax.ExplicitVRLittleEndian,
    TransferSyntax.ExplicitVRBigEndian,
    // Compressed (requires Transcoding.initializeAsync())
    TransferSyntax.RleLossless,
    TransferSyntax.JpegBaseline,
    TransferSyntax.JpegLossless,
    TransferSyntax.JpegLsLossless,
    TransferSyntax.JpegLsLossy,
    TransferSyntax.Jpeg2000Lossless,
    TransferSyntax.Jpeg2000Lossy,
    TransferSyntax.HtJpeg2000Lossless,
    TransferSyntax.HtJpeg2000LosslessRpcl,
    TransferSyntax.HtJpeg2000Lossy
]

// Accepted abstract syntaxes (SOP classes)
export const ACCEPTED_ABSTRACT_SYNTAXES = [
    // Verification
    SopClass.Verification,

    // CR/DX
    StorageClass.ComputedRadiographyImageStorage,
    StorageClass.DigitalXRayImageStorageForPresentation,
    StorageClass.DigitalXRayImageStorageForProcessing,
    StorageClass.DigitalMammographyXRayImageStorageForPresentation,
    StorageClass.DigitalMammographyXRayImageStorageForProcessing,
    StorageClass.DigitalIntraOralXRayImageStorageForPresentation,
    StorageClass.DigitalIntraOralXRayImageStorageForProcessing,

    // CT
    StorageClass.CtImageStorage,
    StorageClass.EnhancedCtImageStorage,
    StorageClass.LegacyConvertedEnhancedCtImageStorage,

    // MR
    StorageClass.MrImageStorage,
    StorageClass.EnhancedMrImageStorage,
    StorageClass.EnhancedMrColorImageStorage,
    StorageClass.LegacyConvertedEnhancedMrImageStorage,

    // Ultrasound
    StorageClass.UltrasoundImageStorage,
    StorageClass.UltrasoundMultiFrameImageStorage,
    StorageClass.EnhancedUsVolumeStorage,

    // Nuclear Medicine / PET
    StorageClass.NuclearMedicineImageStorage,
    StorageClass.PositronEmissionTomographyImageStorage,
    StorageClass.EnhancedPetImageStorage,
    StorageClass.LegacyConvertedEnhancedPetImageStorage,

    // Secondary Capture
    StorageClass.SecondaryCaptureImageStorage,
    StorageClass.MultiFrameGrayscaleByteSecondaryCaptureImageStorage,
    StorageClass.MultiFrameGrayscaleWordSecondaryCaptureImageStorage,
    StorageClass.MultiFrameTrueColorSecondaryCaptureImageStorage,
    StorageClass.MultiFrameSingleBitSecondaryCaptureImageStorage,

    // XA / XRF
    StorageClass.XRayAngiographicImageStorage,
    StorageClass.EnhancedXaImageStorage,
    StorageClass.XRayRadiofluoroscopicImageStorage,
    StorageClass.EnhancedXrfImageStorage,

    // RT
    StorageClass.RtImageStorage,
    StorageClass.RtDoseStorage,
    StorageClass.RtStructureSetStorage,
    StorageClass.RtPlanStorage,
    StorageClass.RtBeamsTreatmentRecordStorage,
    StorageClass.RtBrachyTreatmentRecordStorage,
    StorageClass.RtTreatmentSummaryRecordStorage,

    // VL (Visible Light)
    StorageClass.VlEndoscopicImageStorage,
    StorageClass.VlMicroscopicImageStorage,
    StorageClass.VlSlideCoordinatesMicroscopicImageStorage,
    StorageClass.VlPhotographicImageStorage,
    StorageClass.VlWholeSlideMicroscopyImageStorage,
    StorageClass.OphthalmicPhotography8BitImageStorage,
    StorageClass.OphthalmicPhotography16BitImageStorage,
    StorageClass.OphthalmicTomographyImageStorage,

    // Structured Reports
    StorageClass.BasicTextSrStorage,
    StorageClass.EnhancedSrStorage,
    StorageClass.ComprehensiveSrStorage,
    StorageClass.Comprehensive3dSrStorage,
    StorageClass.MammographyCadSrStorage,
    StorageClass.ChestCadSrStorage,
    StorageClass.XRayRadiationDoseSrStorage,

    // Presentation State
    StorageClass.GrayscaleSoftcopyPresentationStateStorage,
    StorageClass.ColorSoftcopyPresentationStateStorage,
    StorageClass.PseudoColorSoftcopyPresentationStateStorage,
    StorageClass.BlendingSoftcopyPresentationStateStorage,

    // Segmentation
    StorageClass.SegmentationStorage,
    StorageClass.SurfaceSegmentationStorage,

    // Other common types
    StorageClass.EncapsulatedPdfStorage,
    StorageClass.EncapsulatedCdaStorage,
    StorageClass.RawDataStorage,
    StorageClass.SpatialRegistrationStorage,
    StorageClass.SpatialFiducialsStorage,
    StorageClass.DeformableSpatialRegistrationStorage,

    // Key Object Selection
    StorageClass.KeyObjectSelectionDocumentStorage
]
