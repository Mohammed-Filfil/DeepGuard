import exifr from 'exifr';

export type MetadataInspectionStatus =
  | 'ok'
  | 'no_metadata'
  | 'unsupported_format'
  | 'error';

export interface MetadataDateField {
  display: string;
  hasTimezone: boolean;
}

export interface GpsMetadataSummary {
  present: boolean;
  latitude?: number;
  longitude?: number;
  altitude?: string;
  timestampUtc?: string;
}

export interface AdditionalMetadataRow {
  section: string;
  tag: string;
  value: string;
}

export interface ExtractedImageMetadata {
  status: MetadataInspectionStatus;
  statusMessage?: string;
  parseWarnings: string[];
  inspectedAt: string;
  fileDetails: {
    name: string;
    sizeBytes: number;
    mimeType: string;
  };
  imageProperties: {
    width: number | null;
    height: number | null;
  };
  cameraDetails: {
    manufacturer: string;
    model: string;
    lens: string;
    iso: string;
    exposureTime: string;
    aperture: string;
    focalLength: string;
  };
  dates: {
    captureDate: string;
    modificationDate: string;
    captureHasTimezone: boolean;
    modificationHasTimezone: boolean;
  };
  software: {
    software: string;
    editingTools: string;
  };
  gps: GpsMetadataSummary;
  additionalMetadata: AdditionalMetadataRow[];
}

const NOT_PRESENT = 'Not present';

const PRIMARY_EXIF_TAGS = new Set([
  'Make',
  'Model',
  'LensModel',
  'Lens',
  'ISO',
  'ISOSpeedRatings',
  'PhotographicSensitivity',
  'ExposureTime',
  'FNumber',
  'ApertureValue',
  'FocalLength',
  'DateTimeOriginal',
  'CreateDate',
  'DateTimeDigitized',
  'ModifyDate',
  'OffsetTimeOriginal',
  'OffsetTimeDigitized',
  'OffsetTime',
  'Software',
  'ProcessingSoftware',
  'CreatorTool',
  'HistorySoftwareAgent',
  'OriginatingProgram',
]);

const GPS_PRIVACY_TAGS = new Set([
  'latitude',
  'longitude',
  'GPSLatitude',
  'GPSLatitudeRef',
  'GPSLongitude',
  'GPSLongitudeRef',
  'GPSAltitude',
  'GPSAltitudeRef',
  'GPSPosition',
  'GPSTimeStamp',
  'GPSDateStamp',
  'GPSImgDirection',
  'GPSImgDirectionRef',
  'GPSSpeed',
  'GPSSpeedRef',
  'GPSDestLatitude',
  'GPSDestLatitudeRef',
  'GPSDestLongitude',
  'GPSDestLongitudeRef',
  'GPSAreaInformation',
]);

type DetectedContainer =
  | 'jpeg'
  | 'png'
  | 'webp'
  | 'tiff'
  | 'heic_avif'
  | 'gif'
  | 'bmp'
  | 'svg'
  | 'unknown';

function detectContainerFromBytes(bytes: Uint8Array, file: File): DetectedContainer {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'jpeg';
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return 'png';
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'webp';
  }
  if (
    bytes.length >= 4 &&
    ((bytes[0] === 0x49 && bytes[1] === 0x49 && bytes[2] === 0x2a && bytes[3] === 0x00) ||
      (bytes[0] === 0x4d && bytes[1] === 0x4d && bytes[2] === 0x00 && bytes[3] === 0x2a))
  ) {
    return 'tiff';
  }
  if (
    bytes.length >= 12 &&
    bytes[4] === 0x66 &&
    bytes[5] === 0x74 &&
    bytes[6] === 0x79 &&
    bytes[7] === 0x70
  ) {
    return 'heic_avif';
  }
  if (bytes.length >= 4 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) {
    return 'gif';
  }
  if (bytes.length >= 2 && bytes[0] === 0x42 && bytes[1] === 0x4d) {
    return 'bmp';
  }

  const lowerName = file.name.toLowerCase();
  const lowerType = file.type.toLowerCase();
  if (lowerType === 'image/webp' || lowerName.endsWith('.webp')) {
    return 'webp';
  }
  if (lowerType === 'image/svg+xml' || lowerName.endsWith('.svg')) {
    return 'svg';
  }

  return 'unknown';
}

function asNonEmptyString(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') {
    const trimmed = value.replace(/\0/g, '').trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(value);
  }
  if (Array.isArray(value) && value.length > 0) {
    const joined = value
      .map((item) => asNonEmptyString(item))
      .filter((item): item is string => Boolean(item))
      .join(', ');
    return joined.length > 0 ? joined : null;
  }
  return null;
}

function formatExposureTime(value: unknown): string {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return NOT_PRESENT;
  }
  if (value < 1) {
    const reciprocal = 1 / value;
    const roundedReciprocal = Math.round(reciprocal);
    if (Math.abs(reciprocal - roundedReciprocal) < 0.05 && roundedReciprocal > 0) {
      return `1/${roundedReciprocal} s (${Number(value.toFixed(6))} s)`;
    }
    return `${Number(value.toFixed(6))} s`;
  }
  return `${Number(value.toFixed(3))} s`;
}

function formatAperture(fNumber: unknown, apertureValue: unknown): string {
  if (typeof fNumber === 'number' && Number.isFinite(fNumber) && fNumber > 0) {
    return `f/${Number(fNumber.toFixed(2))}`;
  }
  if (typeof apertureValue === 'number' && Number.isFinite(apertureValue) && apertureValue > 0) {
    return `f/${Number(apertureValue.toFixed(2))}`;
  }
  return NOT_PRESENT;
}

function formatFocalLength(focalLength: unknown): string {
  if (typeof focalLength === 'number' && Number.isFinite(focalLength) && focalLength > 0) {
    return `${Number(focalLength.toFixed(2))} mm`;
  }
  return NOT_PRESENT;
}

function formatExifDate(
  rawDate: unknown,
  offsetTag: unknown
): { value: string; hasTimezone: boolean } {
  const rawStr = asNonEmptyString(rawDate);
  if (!rawStr) {
    return { value: NOT_PRESENT, hasTimezone: false };
  }

  // Check if the embedded string itself already carries an explicit offset or Z
  const hasInlineOffset = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(rawStr);
  const explicitOffset = asNonEmptyString(offsetTag);

  if (hasInlineOffset) {
    return { value: rawStr, hasTimezone: true };
  }
  if (explicitOffset) {
    return { value: `${rawStr} (Offset: ${explicitOffset})`, hasTimezone: true };
  }
  return {
    value: `${rawStr} (No timezone offset recorded)`,
    hasTimezone: false,
  };
}

function formatMetadataCellValue(value: unknown): string {
  if (value === null || value === undefined) return NOT_PRESENT;
  if (typeof value === 'string') {
    const cleaned = value.replace(/\0/g, '').trim();
    return cleaned.length > 0 ? cleaned : '(empty)';
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  if (value instanceof Uint8Array || value instanceof ArrayBuffer) {
    const byteLength = value instanceof Uint8Array ? value.byteLength : value.byteLength;
    return `(binary data, ${byteLength} bytes)`;
  }
  if (Array.isArray(value)) {
    if (value.length === 0) return '(empty array)';
    if (value.length > 12) {
      const preview = value.slice(0, 6).map((v) => String(v)).join(', ');
      return `[${preview}, ... (${value.length} items)]`;
    }
    return value.map((v) => formatMetadataCellValue(v)).join(', ');
  }
  if (typeof value === 'object') {
    try {
      const serialized = JSON.stringify(value);
      return serialized.length > 180 ? `${serialized.slice(0, 177)}...` : serialized;
    } catch {
      return '[object]';
    }
  }
  return String(value);
}

function hasAnyKeys(obj: unknown): obj is Record<string, unknown> {
  return Boolean(obj && typeof obj === 'object' && Object.keys(obj as Record<string, unknown>).length > 0);
}

export async function inspectImageMetadata(
  file: File,
  decodedDimensions?: { width: number; height: number } | null
): Promise<ExtractedImageMetadata> {
  const inspectedAt = new Date().toISOString();
  const baseDetails = {
    name: file.name,
    sizeBytes: file.size,
    mimeType: file.type || 'Not reported',
  };
  const imageProperties = {
    width: decodedDimensions?.width ?? null,
    height: decodedDimensions?.height ?? null,
  };

  const emptyCamera = {
    manufacturer: NOT_PRESENT,
    model: NOT_PRESENT,
    lens: NOT_PRESENT,
    iso: NOT_PRESENT,
    exposureTime: NOT_PRESENT,
    aperture: NOT_PRESENT,
    focalLength: NOT_PRESENT,
  };

  const emptyDates = {
    captureDate: NOT_PRESENT,
    modificationDate: NOT_PRESENT,
    captureHasTimezone: false,
    modificationHasTimezone: false,
  };

  const emptySoftware = {
    software: NOT_PRESENT,
    editingTools: NOT_PRESENT,
  };

  let buffer: ArrayBuffer;
  try {
    buffer = await file.arrayBuffer();
  } catch (err) {
    return {
      status: 'error',
      statusMessage:
        err instanceof Error
          ? `Failed to read image bytes locally: ${err.message}`
          : 'Failed to read image bytes locally.',
      parseWarnings: [],
      inspectedAt,
      fileDetails: baseDetails,
      imageProperties,
      cameraDetails: emptyCamera,
      dates: emptyDates,
      software: emptySoftware,
      gps: { present: false },
      additionalMetadata: [],
    };
  }

  const headerBytes = new Uint8Array(buffer.slice(0, 16));
  const container = detectContainerFromBytes(headerBytes, file);

  if (container === 'webp') {
    return {
      status: 'unsupported_format',
      statusMessage:
        'WebP embedded metadata parsing is not supported by the local exifr library. Embedded EXIF/XMP/IPTC metadata inspection currently supports JPEG and PNG (as well as TIFF, HEIC, and AVIF).',
      parseWarnings: [],
      inspectedAt,
      fileDetails: baseDetails,
      imageProperties,
      cameraDetails: emptyCamera,
      dates: emptyDates,
      software: emptySoftware,
      gps: { present: false },
      additionalMetadata: [],
    };
  }

  if (container === 'gif' || container === 'bmp' || container === 'svg' || container === 'unknown') {
    return {
      status: 'unsupported_format',
      statusMessage:
        container === 'unknown'
          ? 'Unrecognized or unsupported image header. Local metadata parsing supports valid JPEG and PNG (as well as TIFF, HEIC, and AVIF) files.'
          : `Format "${container.toUpperCase()}" does not support EXIF metadata extraction in this local parser. Use JPEG or PNG images for embedded EXIF inspection.`,
      parseWarnings: [],
      inspectedAt,
      fileDetails: baseDetails,
      imageProperties,
      cameraDetails: emptyCamera,
      dates: emptyDates,
      software: emptySoftware,
      gps: { present: false },
      additionalMetadata: [],
    };
  }

  let parsed: Record<string, any> | undefined;
  try {
    parsed = await exifr.parse(buffer, {
      tiff: true,
      ifd1: true,
      exif: true,
      gps: true,
      interop: true,
      xmp: true,
      iptc: true,
      icc: true,
      jfif: false,
      ihdr: false,
      reviveValues: false,
      mergeOutput: false,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unknown metadata parsing error.';
    if (/unknown file format/i.test(msg)) {
      return {
        status: 'unsupported_format',
        statusMessage:
          'Unsupported or unrecognized image format for embedded metadata parsing. Local inspection supports valid JPEG and PNG files.',
        parseWarnings: [],
        inspectedAt,
        fileDetails: baseDetails,
        imageProperties,
        cameraDetails: emptyCamera,
        dates: emptyDates,
        software: emptySoftware,
        gps: { present: false },
        additionalMetadata: [],
      };
    }
    return {
      status: 'error',
      statusMessage: `Metadata parsing failed: ${msg}`,
      parseWarnings: [],
      inspectedAt,
      fileDetails: baseDetails,
      imageProperties,
      cameraDetails: emptyCamera,
      dates: emptyDates,
      software: emptySoftware,
      gps: { present: false },
      additionalMetadata: [],
    };
  }

  const parseWarnings: string[] = Array.isArray(parsed?.errors)
    ? parsed.errors.map((e: unknown) => (e instanceof Error ? e.message : String(e)))
    : [];

  const segmentMap: { key: string; label: string }[] = [
    { key: 'ifd0', label: 'IFD0 (Image)' },
    { key: 'exif', label: 'EXIF' },
    { key: 'gps', label: 'GPS' },
    { key: 'interop', label: 'Interop' },
    { key: 'ifd1', label: 'IFD1 (Thumbnail)' },
    { key: 'xmp', label: 'XMP' },
    { key: 'iptc', label: 'IPTC' },
    { key: 'icc', label: 'ICC Profile' },
  ];

  const hasReadableSegments = segmentMap.some(({ key }) => hasAnyKeys(parsed?.[key]));

  if (!hasReadableSegments) {
    if (parseWarnings.length > 0) {
      return {
        status: 'error',
        statusMessage: `Metadata parsing failed: ${parseWarnings[0]}`,
        parseWarnings,
        inspectedAt,
        fileDetails: baseDetails,
        imageProperties,
        cameraDetails: emptyCamera,
        dates: emptyDates,
        software: emptySoftware,
        gps: { present: false },
        additionalMetadata: [],
      };
    }

    return {
      status: 'no_metadata',
      statusMessage: 'No readable embedded metadata found.',
      parseWarnings: [],
      inspectedAt,
      fileDetails: baseDetails,
      imageProperties,
      cameraDetails: emptyCamera,
      dates: emptyDates,
      software: emptySoftware,
      gps: { present: false },
      additionalMetadata: [],
    };
  }

  const ifd0 = (parsed?.ifd0 as Record<string, unknown>) || {};
  const exif = (parsed?.exif as Record<string, unknown>) || {};
  const gps = (parsed?.gps as Record<string, unknown>) || {};
  const xmp = (parsed?.xmp as Record<string, unknown>) || {};
  const iptc = (parsed?.iptc as Record<string, unknown>) || {};

  const cameraDetails = {
    manufacturer: asNonEmptyString(ifd0.Make ?? xmp.Make) ?? NOT_PRESENT,
    model: asNonEmptyString(ifd0.Model ?? xmp.Model) ?? NOT_PRESENT,
    lens: asNonEmptyString(exif.LensModel ?? exif.Lens ?? xmp.LensModel ?? xmp.Lens) ?? NOT_PRESENT,
    iso:
      asNonEmptyString(exif.ISO ?? exif.ISOSpeedRatings ?? exif.PhotographicSensitivity) ??
      NOT_PRESENT,
    exposureTime: formatExposureTime(exif.ExposureTime),
    aperture: formatAperture(exif.FNumber, exif.ApertureValue),
    focalLength: formatFocalLength(exif.FocalLength),
  };

  const captureDateInfo = formatExifDate(
    exif.DateTimeOriginal ?? xmp.DateTimeOriginal ?? exif.CreateDate ?? xmp.CreateDate ?? exif.DateTimeDigitized,
    exif.OffsetTimeOriginal ?? exif.OffsetTimeDigitized
  );
  const modifyDateInfo = formatExifDate(
    ifd0.ModifyDate ?? xmp.ModifyDate,
    exif.OffsetTime
  );

  const dates = {
    captureDate: captureDateInfo.value,
    modificationDate: modifyDateInfo.value,
    captureHasTimezone: captureDateInfo.hasTimezone,
    modificationHasTimezone: modifyDateInfo.hasTimezone,
  };

  const softwareMain =
    asNonEmptyString(ifd0.Software ?? xmp.CreatorTool ?? ifd0.ProcessingSoftware) ?? NOT_PRESENT;

  const editingCandidates = [
    asNonEmptyString(ifd0.ProcessingSoftware),
    asNonEmptyString(xmp.CreatorTool),
    asNonEmptyString(xmp.HistorySoftwareAgent),
    asNonEmptyString(iptc.OriginatingProgram),
    asNonEmptyString(ifd0.Software),
  ].filter((item): item is string => Boolean(item));
  const uniqueEditingTools = Array.from(new Set(editingCandidates));

  const software = {
    software: softwareMain,
    editingTools: uniqueEditingTools.length > 0 ? uniqueEditingTools.join(' · ') : NOT_PRESENT,
  };

  const hasLatLon =
    typeof gps.latitude === 'number' &&
    Number.isFinite(gps.latitude) &&
    typeof gps.longitude === 'number' &&
    Number.isFinite(gps.longitude);

  const gpsSummary: GpsMetadataSummary = hasLatLon
    ? {
        present: true,
        latitude: gps.latitude as number,
        longitude: gps.longitude as number,
        altitude:
          typeof gps.GPSAltitude === 'number' && Number.isFinite(gps.GPSAltitude)
            ? `${Number((gps.GPSAltitude as number).toFixed(2))} m`
            : undefined,
        timestampUtc:
          asNonEmptyString(gps.GPSDateStamp) && asNonEmptyString(gps.GPSTimeStamp)
            ? `${asNonEmptyString(gps.GPSDateStamp)} ${asNonEmptyString(gps.GPSTimeStamp)}`
            : undefined,
      }
    : { present: false };

  const additionalMetadata: AdditionalMetadataRow[] = [];
  for (const { key, label } of segmentMap) {
    const block = parsed?.[key];
    if (!hasAnyKeys(block)) continue;
    for (const [tag, rawVal] of Object.entries(block)) {
      if (PRIMARY_EXIF_TAGS.has(tag)) continue;
      if (key === 'gps' || GPS_PRIVACY_TAGS.has(tag)) continue;
      if (rawVal === undefined || rawVal === null) continue;
      additionalMetadata.push({
        section: label,
        tag,
        value: formatMetadataCellValue(rawVal),
      });
    }
  }

  return {
    status: 'ok',
    parseWarnings,
    inspectedAt,
    fileDetails: baseDetails,
    imageProperties,
    cameraDetails,
    dates,
    software,
    gps: gpsSummary,
    additionalMetadata,
  };
}
