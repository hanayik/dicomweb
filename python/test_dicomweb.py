#!/usr/bin/env python3
"""
Test script for DICOMweb server using dicomweb-client library.
Tests STOW-RS, QIDO-RS, and WADO-RS endpoints.
"""

from pathlib import Path
from dicomweb_client.api import DICOMwebClient
import pydicom
import numpy as np


def compare_dicom_datasets(original: pydicom.Dataset, retrieved: pydicom.Dataset) -> tuple[bool, list[str]]:
    """Compare two DICOM datasets and return (match, differences)."""
    differences = []

    # Compare key identifying attributes
    key_attrs = [
        "SOPInstanceUID", "SeriesInstanceUID", "StudyInstanceUID",
        "PatientID", "PatientName", "Modality", "Rows", "Columns",
        "BitsAllocated", "BitsStored", "HighBit", "PixelRepresentation"
    ]

    for attr in key_attrs:
        orig_val = getattr(original, attr, None)
        retr_val = getattr(retrieved, attr, None)
        if orig_val != retr_val:
            differences.append(f"{attr}: original={orig_val}, retrieved={retr_val}")

    # Compare pixel data
    if hasattr(original, "PixelData") and hasattr(retrieved, "PixelData"):
        orig_pixels = original.pixel_array
        retr_pixels = retrieved.pixel_array

        if orig_pixels.shape != retr_pixels.shape:
            differences.append(f"PixelData shape mismatch: {orig_pixels.shape} vs {retr_pixels.shape}")
        elif not np.array_equal(orig_pixels, retr_pixels):
            diff_count = np.sum(orig_pixels != retr_pixels)
            differences.append(f"PixelData mismatch: {diff_count} pixels differ")
    elif hasattr(original, "PixelData") != hasattr(retrieved, "PixelData"):
        differences.append("PixelData presence mismatch")

    return len(differences) == 0, differences


def main():
    # Setup client
    base_url = "http://localhost:3000/dicomweb"
    print(f"Connecting to DICOMweb server at {base_url}")
    client = DICOMwebClient(url=base_url)

    # Path to test DICOM files
    test_data_dir = Path(__file__).parent.parent / "test-data" / "T1-brain"
    dcm_files = sorted(test_data_dir.glob("*.dcm"))

    if not dcm_files:
        print(f"No DICOM files found in {test_data_dir}")
        return

    print(f"\nFound {len(dcm_files)} DICOM files to upload")

    # --- STOW-RS: Store instances ---
    print("\n=== STOW-RS: Storing instances ===")
    datasets = []
    for dcm_file in dcm_files:
        ds = pydicom.dcmread(dcm_file)
        datasets.append(ds)
    print(f"  Loaded {len(datasets)} DICOM files")

    # Get UIDs from first dataset for later queries
    study_uid = datasets[0].StudyInstanceUID
    series_uid = datasets[0].SeriesInstanceUID
    sop_uid = datasets[0].SOPInstanceUID

    print(f"\nUploading {len(datasets)} instances...")
    try:
        client.store_instances(datasets=datasets)
        print("  STOW-RS: Success!")
    except Exception as e:
        print(f"  STOW-RS failed: {e}")
        print("  (Continuing with existing data...)")

    # --- QIDO-RS: Search for studies ---
    print("\n=== QIDO-RS: Searching for studies ===")
    try:
        studies = client.search_for_studies()
        print(f"  Found {len(studies)} study(ies)")
        for study in studies:
            uid = study.get("0020000D", {}).get("Value", ["N/A"])[0]
            print(f"    StudyInstanceUID: {uid}")
    except Exception as e:
        print(f"  Search for studies failed: {e}")

    # --- QIDO-RS: Search for series ---
    print(f"\n=== QIDO-RS: Searching for series in study ===")
    print(f"  StudyInstanceUID: {study_uid}")
    try:
        series_list = client.search_for_series(study_instance_uid=study_uid)
        print(f"  Found {len(series_list)} series")
        for series in series_list:
            uid = series.get("0020000E", {}).get("Value", ["N/A"])[0]
            print(f"    SeriesInstanceUID: {uid}")
    except Exception as e:
        print(f"  Search for series failed: {e}")

    # --- QIDO-RS: Search for instances ---
    print(f"\n=== QIDO-RS: Searching for instances in series ===")
    print(f"  SeriesInstanceUID: {series_uid}")
    try:
        instances = client.search_for_instances(
            study_instance_uid=study_uid,
            series_instance_uid=series_uid
        )
        print(f"  Found {len(instances)} instance(s)")
        for inst in instances[:3]:  # Show first 3
            uid = inst.get("00080018", {}).get("Value", ["N/A"])[0]
            print(f"    SOPInstanceUID: {uid}")
        if len(instances) > 3:
            print(f"    ... and {len(instances) - 3} more")
    except Exception as e:
        print(f"  Search for instances failed: {e}")

    # --- WADO-RS: Retrieve study metadata ---
    print(f"\n=== WADO-RS: Retrieving study metadata ===")
    try:
        metadata = client.retrieve_study_metadata(study_instance_uid=study_uid)
        print(f"  Retrieved metadata for {len(metadata)} instance(s)")
    except Exception as e:
        print(f"  Retrieve study metadata failed: {e}")

    # --- WADO-RS: Retrieve single instance ---
    print(f"\n=== WADO-RS: Retrieving single instance ===")
    print(f"  SOPInstanceUID: {sop_uid}")
    try:
        retrieved = client.retrieve_instance(
            study_instance_uid=study_uid,
            series_instance_uid=series_uid,
            sop_instance_uid=sop_uid
        )
        print(f"  Retrieved instance: {type(retrieved)}")
        if hasattr(retrieved, "PatientID"):
            print(f"    PatientID: {retrieved.PatientID}")

        # Verify data integrity against source file
        print("  Verifying data integrity...")
        original = datasets[0]  # First dataset matches sop_uid
        match, diffs = compare_dicom_datasets(original, retrieved)
        if match:
            print("    Data integrity verified: PASS")
        else:
            print("    Data integrity: FAIL")
            for diff in diffs:
                print(f"      - {diff}")
    except Exception as e:
        print(f"  Retrieve instance failed: {e}")

    # --- WADO-RS: Retrieve rendered image ---
    print(f"\n=== WADO-RS: Retrieving rendered image (JPEG) ===")
    try:
        rendered = client.retrieve_instance_rendered(
            study_instance_uid=study_uid,
            series_instance_uid=series_uid,
            sop_instance_uid=sop_uid,
            media_types=("image/jpeg",)
        )
        print(f"  Retrieved rendered image: {len(rendered)} bytes")

        # Save the rendered image
        output_path = Path(__file__).parent / "rendered_output.jpg"
        with open(output_path, "wb") as f:
            f.write(rendered)
        print(f"  Saved to: {output_path}")
    except Exception as e:
        print(f"  Retrieve rendered image failed: {e}")

    # --- WADO-RS: Retrieve series metadata ---
    print(f"\n=== WADO-RS: Retrieving series metadata ===")
    try:
        series_metadata = client.retrieve_series_metadata(
            study_instance_uid=study_uid,
            series_instance_uid=series_uid
        )
        print(f"  Retrieved metadata for {len(series_metadata)} instance(s) in series")
    except Exception as e:
        print(f"  Retrieve series metadata failed: {e}")

    # --- WADO-RS: Retrieve instance metadata ---
    print(f"\n=== WADO-RS: Retrieving instance metadata ===")
    try:
        instance_metadata = client.retrieve_instance_metadata(
            study_instance_uid=study_uid,
            series_instance_uid=series_uid,
            sop_instance_uid=sop_uid
        )
        # instance_metadata is a dict (DICOM+JSON), not a list
        print(f"  Retrieved instance metadata with {len(instance_metadata)} attributes")
        # Show patient ID if available
        patient_id = instance_metadata.get("00100020", {}).get("Value", ["N/A"])[0]
        print(f"    PatientID: {patient_id}")
    except Exception as e:
        print(f"  Retrieve instance metadata failed: {e}")

    # --- WADO-RS: Retrieve frames ---
    print(f"\n=== WADO-RS: Retrieving frame 1 ===")
    try:
        frames = client.retrieve_instance_frames(
            study_instance_uid=study_uid,
            series_instance_uid=series_uid,
            sop_instance_uid=sop_uid,
            frame_numbers=[1]
        )
        print(f"  Retrieved {len(frames)} frame(s)")
        if frames:
            print(f"    Frame 1 size: {len(frames[0])} bytes")
    except Exception as e:
        print(f"  Retrieve frames failed: {e}")

    # --- WADO-RS: Retrieve rendered frame ---
    print(f"\n=== WADO-RS: Retrieving rendered frame 1 (JPEG) ===")
    try:
        rendered_frames = client.retrieve_instance_frames_rendered(
            study_instance_uid=study_uid,
            series_instance_uid=series_uid,
            sop_instance_uid=sop_uid,
            frame_numbers=[1],
            media_types=("image/jpeg",)
        )
        print(f"  Retrieved rendered frame: {len(rendered_frames)} bytes")
    except Exception as e:
        print(f"  Retrieve rendered frame failed: {e}")

    # --- QIDO-RS: Search with filters ---
    print(f"\n=== QIDO-RS: Search with filters ===")
    try:
        # Get patient ID from the dataset
        patient_id = datasets[0].PatientID
        print(f"  Searching for studies with PatientID={patient_id}")
        filtered_studies = client.search_for_studies(
            search_filters={"PatientID": patient_id}
        )
        print(f"  Found {len(filtered_studies)} study(ies) matching filter")
    except Exception as e:
        print(f"  Filtered search failed: {e}")

    # --- QIDO-RS: Search with limit/offset ---
    print(f"\n=== QIDO-RS: Search with limit/offset ===")
    try:
        limited_instances = client.search_for_instances(
            study_instance_uid=study_uid,
            series_instance_uid=series_uid,
            limit=10,
            offset=5
        )
        print(f"  Retrieved {len(limited_instances)} instances (limit=10, offset=5)")
    except Exception as e:
        print(f"  Limited search failed: {e}")

    # --- WADO-RS: Retrieve full series ---
    print(f"\n=== WADO-RS: Retrieving full series ===")
    try:
        # Note: This retrieves all instances in the series as DICOM files
        series_instances = client.retrieve_series(
            study_instance_uid=study_uid,
            series_instance_uid=series_uid
        )
        # Convert generator to list to count
        series_list = list(series_instances)
        print(f"  Retrieved {len(series_list)} instance(s) from series")
        if series_list:
            print(f"    First instance type: {type(series_list[0])}")

        # Verify data integrity for all retrieved instances
        print("  Verifying data integrity for all instances...")
        # Build lookup of original datasets by SOPInstanceUID
        original_by_sop = {ds.SOPInstanceUID: ds for ds in datasets}

        passed = 0
        failed = 0
        for retrieved_ds in series_list:
            sop = retrieved_ds.SOPInstanceUID
            if sop in original_by_sop:
                match, diffs = compare_dicom_datasets(original_by_sop[sop], retrieved_ds)
                if match:
                    passed += 1
                else:
                    failed += 1
                    if failed <= 3:  # Only show first 3 failures
                        print(f"    FAIL: {sop}")
                        for diff in diffs:
                            print(f"      - {diff}")
            else:
                failed += 1
                print(f"    FAIL: {sop} - not found in original data")

        if failed == 0:
            print(f"    Data integrity verified: {passed}/{len(series_list)} instances PASS")
        else:
            print(f"    Data integrity: {passed} passed, {failed} failed")
    except Exception as e:
        print(f"  Retrieve series failed: {e}")

    # --- Thumbnail test (custom endpoint, not in dicomweb-client) ---
    print(f"\n=== Thumbnail test (via direct HTTP) ===")
    try:
        import requests
        thumbnail_url = f"{base_url}/studies/{study_uid}/series/{series_uid}/instances/{sop_uid}/thumbnail"
        response = requests.get(thumbnail_url)
        if response.status_code == 200:
            print(f"  Retrieved thumbnail: {len(response.content)} bytes")
            thumb_path = Path(__file__).parent / "thumbnail_output.jpg"
            with open(thumb_path, "wb") as f:
                f.write(response.content)
            print(f"  Saved to: {thumb_path}")
        else:
            print(f"  Thumbnail request failed: {response.status_code}")
    except Exception as e:
        print(f"  Thumbnail test failed: {e}")

    print("\n=== All tests completed ===")


if __name__ == "__main__":
    main()
