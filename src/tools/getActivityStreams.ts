import { z } from 'zod';
import { stravaApi } from '../stravaClient.js';
import { stravaIdSchema } from '../ids.js';

// Define stream types available in Strava API
const STREAM_TYPES = [
    'time', 'distance', 'latlng', 'altitude', 'velocity_smooth',
    'heartrate', 'cadence', 'watts', 'temp', 'moving', 'grade_smooth'
] as const;

// Define resolution types
const RESOLUTION_TYPES = ['low', 'medium', 'high'] as const;

// Input schema using Zod
export const inputSchema = z.object({
    id: stravaIdSchema(
        'The Strava activity identifier to fetch streams for. This can be obtained from activity URLs or the get-activities tool.'
    ),
    types: z.array(z.enum(STREAM_TYPES))
        .default(['time', 'distance', 'heartrate', 'cadence', 'watts'])
        .describe(
            'Array of stream types to fetch. Available types:\n' +
            '- time: Time in seconds from start\n' +
            '- distance: Distance in meters from start\n' +
            '- latlng: Array of [latitude, longitude] pairs\n' +
            '- altitude: Elevation in meters\n' +
            '- velocity_smooth: Smoothed speed in meters/second\n' +
            '- heartrate: Heart rate in beats per minute\n' +
            '- cadence: Cadence in revolutions per minute\n' +
            '- watts: Power output in watts\n' +
            '- temp: Temperature in Celsius\n' +
            '- moving: Boolean indicating if moving\n' +
            '- grade_smooth: Road grade as percentage'
        ),
    resolution: z.enum(RESOLUTION_TYPES).optional()
        .describe(
            'Data resolution of the raw samples. Ignored when max_points is set, which always reads the full stream:\n' +
            '- low: ~100 points\n' +
            '- medium: ~1000 points\n' +
            '- high: ~10000 points (warning: very large payload, may cause slowness)\n' +
            'Defaults to "low" when omitted. For analysis, prefer max_points.'
        ),
    series_type: z.enum(['time', 'distance']).optional()
        .default('distance')
        .describe(
            'Optional base series type for the streams:\n' +
            '- time: Data points are indexed by time (seconds from start)\n' +
            '- distance: Data points are indexed by distance (meters from start)\n' +
            'Useful for comparing different activities or analyzing specific segments.'
        ),
    page: z.number().optional().default(1)
        .describe(
            'Optional page number for paginated results. Use with points_per_page to retrieve specific data ranges.\n' +
            'Example: page=2 with points_per_page=100 gets points 101-200.'
        ),
    points_per_page: z.number().optional().default(100)
        .describe(
            'Optional number of data points per page. Special values:\n' +
            '- Positive number: Returns that many points per page\n' +
            '- -1: Returns ALL data points split into multiple messages (~1000 points each)\n' +
            'Use -1 when you need the complete activity data for analysis.'
        ),
    format: z.enum(['compact', 'verbose']).optional().default('compact')
        .describe(
            'Output format:\n' +
            '- compact: Raw arrays, minified JSON (~70-80% smaller, LLM-friendly)\n' +
            '- verbose: Human-readable objects with formatted values (backward compatible)'
        ),
    max_points: z.number().int().min(1).optional()
        .describe(
            'Recommended for analysis. Summarizes an activity with more samples than this into this many equal time ' +
            'buckets, the same for every stream: time-weighted avg, min and max for numeric streams, distance at the ' +
            'end of the bucket, one recorded latlng point, and the share of time moving. Pauses in the recording are ' +
            'left out, and a bucket inside a pause is null. metadata.method explains the values.'
        ),
    summary_only: z.boolean().optional().default(false)
        .describe(
            'If true, returns only metadata and statistics (min/max/avg) without raw stream data. ' +
            'Much faster and smaller response. Ideal for quick activity overviews or when raw data is not needed.'
        )
});

// Type for the input parameters
type GetActivityStreamsParams = z.infer<typeof inputSchema>;

// Stream interfaces based on Strava API types
interface BaseStream {
    type: string;
    data: any[];
    series_type: 'distance' | 'time';
    original_size: number;
    resolution: 'low' | 'medium' | 'high';
}

interface TimeStream extends BaseStream {
    type: 'time';
    data: number[]; // seconds
}

interface DistanceStream extends BaseStream {
    type: 'distance';
    data: number[]; // meters
}

interface LatLngStream extends BaseStream {
    type: 'latlng';
    data: [number, number][]; // [latitude, longitude]
}

interface AltitudeStream extends BaseStream {
    type: 'altitude';
    data: number[]; // meters
}

interface VelocityStream extends BaseStream {
    type: 'velocity_smooth';
    data: number[]; // meters per second
}

interface HeartrateStream extends BaseStream {
    type: 'heartrate';
    data: number[]; // beats per minute
}

interface CadenceStream extends BaseStream {
    type: 'cadence';
    data: number[]; // rpm
}

interface PowerStream extends BaseStream {
    type: 'watts';
    data: number[]; // watts
}

interface TempStream extends BaseStream {
    type: 'temp';
    data: number[]; // celsius
}

interface MovingStream extends BaseStream {
    type: 'moving';
    data: boolean[];
}

interface GradeStream extends BaseStream {
    type: 'grade_smooth';
    data: number[]; // percent grade
}

type StreamSet = (TimeStream | DistanceStream | LatLngStream | AltitudeStream | 
                 VelocityStream | HeartrateStream | CadenceStream | PowerStream | 
                 TempStream | MovingStream | GradeStream)[];

// Formatting functions (exported for testing)
export function formatStreamDataCompact(stream: BaseStream, data: any[]): any {
    switch (stream.type) {
        case 'latlng':
            return data as [number, number][];
        case 'time':
        case 'distance':
        case 'altitude':
        case 'velocity_smooth':
        case 'heartrate':
        case 'cadence':
        case 'watts':
        case 'temp':
        case 'grade_smooth':
            return data as number[];
        case 'moving':
            return data as boolean[];
        default:
            return data;
    }
}

export function formatStreamDataVerbose(stream: BaseStream, data: any[]): any {
    switch (stream.type) {
        case 'latlng': {
            const latlngData = data as [number, number][];
            return latlngData.map(([lat, lng]) => ({
                latitude: Number(lat.toFixed(6)),
                longitude: Number(lng.toFixed(6))
            }));
        }
        
        case 'time': {
            const timeData = data as number[];
            return timeData.map(seconds => ({
                seconds_from_start: seconds,
                formatted: new Date(seconds * 1000).toISOString().substr(11, 8)
            }));
        }
        
        case 'distance': {
            const distanceData = data as number[];
            return distanceData.map(meters => ({
                meters,
                kilometers: Number((meters / 1000).toFixed(2))
            }));
        }
        
        case 'velocity_smooth': {
            const velocityData = data as number[];
            return velocityData.map(mps => ({
                meters_per_second: mps,
                kilometers_per_hour: Number((mps * 3.6).toFixed(1))
            }));
        }
        
        case 'heartrate':
        case 'cadence':
        case 'watts':
        case 'temp': {
            const numericData = data as number[];
            return numericData.map(v => Number(v));
        }
        
        case 'grade_smooth': {
            const gradeData = data as number[];
            return gradeData.map(grade => Number(grade.toFixed(1)));
        }
        
        case 'moving':
            return data as boolean[];
        
        default:
            return data;
    }
}

// Keep the first maxPoints-1 sorted indices and always the last one
function keepLast(sorted: number[], maxPoints: number): number[] {
    if (sorted.length <= maxPoints) return sorted;
    return [...sorted.slice(0, Math.max(0, maxPoints - 1)), sorted[sorted.length - 1]!];
}

// Peak and valley indices near one target index in numeric data (at most two)
function extremaNear(numericData: number[], targetIdx: number): number[] {
    const window = 3;
    const start = Math.max(1, targetIdx - window);
    const end = Math.min(numericData.length - 2, targetIdx + window);
    let maxIdx = targetIdx;
    let minIdx = targetIdx;
    for (let j = start; j <= end; j++) {
        const val = numericData[j];
        const maxVal = numericData[maxIdx];
        const minVal = numericData[minIdx];
        if (val !== undefined && maxVal !== undefined && val > maxVal) maxIdx = j;
        if (val !== undefined && minVal !== undefined && val < minVal) minIdx = j;
    }
    const targetVal = numericData[targetIdx];
    const found: number[] = [];
    if (targetVal !== undefined && numericData[maxIdx] !== undefined && maxIdx !== targetIdx
        && Math.abs(numericData[maxIdx]! - targetVal) > targetVal * 0.1) found.push(maxIdx);
    if (targetVal !== undefined && numericData[minIdx] !== undefined && minIdx !== targetIdx
        && Math.abs(numericData[minIdx]! - targetVal) > targetVal * 0.1) found.push(minIdx);
    return found;
}

// Indices of the samples to keep from one stream (exported for testing)
export function downsampleIndices(stream: BaseStream, maxPoints: number): number[] {
    const data = stream.data;
    if (data.length <= maxPoints) {
        return data.map((_, i) => i);
    }

    // Always preserve first and last points
    const step = (data.length - 1) / (maxPoints - 1);

    // For numeric streams, preserve local peaks and valleys
    if (stream.type !== 'latlng' && stream.type !== 'moving') {
        const numericData = data as number[];
        const indices: number[] = [0];

        // Sample at regular intervals, plus a peak or valley near each sample
        for (let i = 1; i < maxPoints - 1; i++) {
            const targetIdx = Math.round(i * step);
            indices.push(targetIdx, ...extremaNear(numericData, targetIdx));
        }

        indices.push(data.length - 1);
        indices.sort((a, b) => a - b);

        // Remove duplicates and limit to maxPoints (keeps first and last)
        return keepLast(Array.from(new Set(indices)), maxPoints);
    } else {
        // For latlng and moving, use uniform sampling
        const indices: number[] = [0];
        for (let i = 1; i < maxPoints - 1; i++) {
            indices.push(Math.round(i * step));
        }
        indices.push(data.length - 1);
        return keepLast(indices, maxPoints);
    }
}

// Intelligent downsampling that preserves peaks and valleys (exported for testing)
export function downsampleStream(stream: BaseStream, maxPoints: number): any[] {
    return downsampleIndices(stream, maxPoints).map(idx => stream.data[idx]);
}

// Downsample all streams of one activity with one uniform shared index set, so
// item i is the same moment in every stream (exported for testing). Streams whose
// length differs from the reference have no shared index space, so their indices
// are scaled proportionally onto their own length.
export function downsampleStreams<T extends BaseStream>(streams: T[], maxPoints: number): T[] {
    if (streams.length === 0) return streams;
    const reference = streams.find(s => s.type === 'time')
        ?? streams.find(s => s.type === 'distance')
        ?? streams[0]!;
    const n = reference.data.length;
    if (n <= maxPoints) return streams;

    // Uniform base grid from the reference, always including first and last
    const denom = Math.max(1, maxPoints - 1);
    const base = Array.from({ length: maxPoints }, (_, k) => Math.round(k * (n - 1) / denom));

    const indices = base;

    return streams.map(stream => {
        const len = stream.data.length;
        if (len === 0) return stream;
        const mapped = len === n
            ? indices
            : indices.map(idx => Math.min(len - 1, Math.round(idx * (len - 1) / Math.max(1, n - 1))));
        return { ...stream, data: mapped.map(idx => stream.data[idx]) };
    });
}

// Loops instead of Math.max(...data): spreading a full stream of a very long activity
// (over ~100,000 samples) overflows the call stack.
const maxOf = (data: number[]): number => data.reduce((a, b) => Math.max(a, b), -Infinity);
const minOf = (data: number[]): number => data.reduce((a, b) => Math.min(a, b), Infinity);

// Calculate optimal chunk size based on estimated JSON size (exported for testing)
export function calculateOptimalChunkSize(
    totalPoints: number,
    numStreamTypes: number,
    format: 'compact' | 'verbose',
    sampleData?: any
): number {
    const TARGET_SIZE_KB = 50;
    
    // Estimate bytes per point based on format
    let bytesPerPoint: number;
    if (format === 'compact') {
        // Compact: arrays, minimal structure
        // Estimate: ~20-30 bytes per point per stream type (numbers, arrays)
        bytesPerPoint = numStreamTypes * 25;
    } else {
        // Verbose: objects with formatted values
        // Estimate: ~100-150 bytes per point per stream type
        bytesPerPoint = numStreamTypes * 120;
    }
    
    // Add overhead for JSON structure (~500 bytes)
    const overhead = 500;
    
    // Calculate chunk size
    const targetBytes = TARGET_SIZE_KB * 1024;
    const estimatedChunkSize = Math.floor((targetBytes - overhead) / bytesPerPoint);
    
    // Ensure reasonable bounds
    const minChunkSize = 50;
    const maxChunkSize = format === 'compact' ? 2000 : 1000;
    
    let chunkSize = Math.max(minChunkSize, Math.min(maxChunkSize, estimatedChunkSize));
    
    // If we have sample data, refine estimate
    if (sampleData) {
        const sampleSize = JSON.stringify(sampleData).length;
        if (sampleSize > 0) {
            const actualBytesPerPoint = sampleSize / Math.min(100, totalPoints);
            chunkSize = Math.floor((targetBytes - overhead) / (actualBytesPerPoint * numStreamTypes));
            chunkSize = Math.max(minChunkSize, Math.min(maxChunkSize, chunkSize));
        }
    }
    
    return chunkSize;
}

// Tool definition
export const getActivityStreamsTool = {
    name: 'get-activity-streams',
    description: 
        'Retrieves detailed time-series data streams from a Strava activity. Perfect for analyzing workout metrics, ' +
        'visualizing routes, or performing detailed activity analysis.\n\n' +
        
        'Key Features:\n' +
        '1. Multiple Data Types: Access various metrics like heart rate, power, speed, GPS coordinates, etc.\n' +
        '2. Flexible Resolution: Choose data density from low (~100 points) to high (~10000 points)\n' +
        '3. Smart Pagination: Get data in manageable chunks optimized for LLM context limits\n' +
        '4. Rich Statistics: Includes min/max/avg for numeric streams\n' +
        '5. Dual Format Support: Compact (LLM-optimized) or verbose (human-readable)\n' +
        '6. Time Buckets: Summarize the full activity with max_points (avg, min and max per time interval)\n\n' +
        
        'Format Options:\n' +
        '- compact (default): Raw arrays, minified JSON, ~70-80% smaller payloads, ideal for LLM processing\n' +
        '- verbose: Human-readable objects with formatted values, backward compatible with legacy format\n\n' +
        
        'Common Use Cases:\n' +
        '- Analyzing workout intensity through heart rate zones\n' +
        '- Calculating power metrics for cycling activities\n' +
        '- Visualizing route data using GPS coordinates\n' +
        '- Analyzing pace and elevation changes\n' +
        '- Detailed segment analysis\n\n' +
        
        'Output Format:\n' +
        '1. Metadata: Activity overview, available streams, data points, units, format info\n' +
        '2. Statistics: Summary stats for each stream type (max/min/avg where applicable)\n' +
        '3. Data: Time-series data in compact arrays or verbose objects (based on format parameter)\n\n' +
        
        'Notes:\n' +
        '- Requires activity:read scope\n' +
        '- Not all streams are available for all activities\n' +
        '- Older activities might have limited data\n' +
        '- Large activities are automatically chunked to ~50KB per message\n' +
        '- For analysis, use max_points: it summarizes the full recording instead of picking samples\n' +
        '- normalized_power uses 30-second windows that never span a pause, so riding between two pauses that are ' +
        'less than 30 seconds apart does not count, and the value is left out when no window fits',
    inputSchema,
    execute: async ({ id, types = ['time', 'distance', 'heartrate', 'cadence', 'watts'], resolution: rawResolution, series_type, page = 1, points_per_page = 100, format = 'compact', max_points, summary_only = false }: GetActivityStreamsParams) => {
        // Default resolution to 'low' for LLM-friendly payloads (issue #14).
        // This intentionally changes prior behavior where omitting resolution returned
        // the full native resolution (often 'high', ~10000 points), causing slow responses.
        // Callers who need more data should explicitly pass resolution: 'medium' or 'high'.
        const resolution = rawResolution ?? 'low';
        const token = process.env.STRAVA_ACCESS_TOKEN;
        if (!token) {
            return {
                content: [{ type: 'text' as const, text: '❌ Missing STRAVA_ACCESS_TOKEN in .env' }],
                isError: true
            };
        }

        try {
            // Set the auth token for this request
            stravaApi.defaults.headers.common['Authorization'] = `Bearer ${token}`;
            
            // Build query parameters
            // Send resolution to control the payload size of raw samples (defaults to 'low' for issue #14)
            const params: Record<string, any> = {};
            // Buckets need the full stream, which Strava returns when no resolution is sent (#103)
            if (max_points === undefined) params.resolution = resolution;
            if (series_type) params.series_type = series_type;

            // Convert query params to string
            const queryString = new URLSearchParams(params).toString();

            // `normalized_power` and the time buckets need the time stream, so fetch it even when the
            // caller did not ask for it, and drop it from the response afterwards so the caller still
            // gets the shape they asked for (#99, point 4).
            const addedTimeStream: boolean =
                (types.includes('watts') || max_points !== undefined) && !types.includes('time');
            const fetchTypes: string[] = addedTimeStream ? [...types, 'time'] : types;

            // Build the endpoint URL with types in the path
            const endpoint = `/activities/${id}/streams/${fetchTypes.join(',')}${queryString ? '?' + queryString : ''}`;
            
            const response = await stravaApi.get<StreamSet>(endpoint);
            let streams = response.data;

            if (!streams || streams.length === 0) {
                return {
                    content: [{ 
                        type: 'text' as const, 
                        text: '⚠️ No streams were returned. This could mean:\n' +
                              '1. The activity was recorded without this data\n' +
                              '2. The activity is not a GPS-based activity\n' +
                              '3. The activity is too old (Strava may not keep all stream data indefinitely)'
                    }],
                    isError: true
                };
            }

            // At this point we know streams[0] exists because we checked length > 0
            let referenceStream = streams[0]!;
            let totalPoints = referenceStream.data.length;
            let wasDownsampled = false;
            let originalPoints = totalPoints;

            // Normalized power is a 30-SECOND window, so it needs the time stream: 30 data
            // points are only 30 seconds when the stream has one point per second (#94).
            // Without a time stream the value cannot be computed correctly, so it is left out.
            const timeStream = streams.find(stream => stream.type === 'time');

            // Generate stream statistics on the ORIGINAL data (before downsampling)
            // so that summary_only mode always reflects the full activity
            const streamStats: Record<string, any> = {};
            streams.forEach(stream => {
                const data = stream.data;
                let stats: any = {
                    total_points: data.length,
                    resolution: stream.resolution,
                    series_type: stream.series_type
                };

                // Add type-specific statistics (guard against empty arrays)
                switch (stream.type) {
                    case 'heartrate': {
                        const hrData = data as number[];
                        if (hrData.length > 0) {
                            stats = {
                                ...stats,
                                max: maxOf(hrData),
                                min: minOf(hrData),
                                avg: Math.round(hrData.reduce((a, b) => a + b, 0) / hrData.length)
                            };
                        }
                        break;
                    }
                    case 'watts': {
                        const powerData = data as number[];
                        if (powerData.length > 0) {
                            const timeData = Array.isArray(timeStream?.data)
                                ? (timeStream!.data as number[])
                                : undefined;
                            const normalizedPower = calculateNormalizedPower(powerData, timeData);
                            stats = {
                                ...stats,
                                max: maxOf(powerData),
                                avg: Math.round(powerData.reduce((a, b) => a + b, 0) / powerData.length),
                                ...(normalizedPower !== null ? {
                                    normalized_power: normalizedPower,
                                    normalized_power_estimated: isNormalizedPowerEstimated(timeData)
                                } : {})
                            };
                        }
                        break;
                    }
                    case 'velocity_smooth': {
                        const velocityData = data as number[];
                        if (velocityData.length > 0) {
                            stats = {
                                ...stats,
                                max_kph: Math.round(maxOf(velocityData) * 3.6 * 10) / 10,
                                avg_kph: Math.round(velocityData.reduce((a, b) => a + b, 0) / velocityData.length * 3.6 * 10) / 10
                            };
                        }
                        break;
                    }
                }

                streamStats[stream.type] = stats;
            });

            // The time stream was fetched only for the power statistics and the buckets. Leaving it
            // in the response would change the shape for a caller who asked for `watts` alone.
            if (addedTimeStream) {
                // The statistics above were computed for every fetched stream, so the time stream
                // that was fetched only for the power calculation is in there too.
                delete streamStats.time;
                streams = streams.filter(stream => stream.type !== 'time');
                if (streams.length === 0) {
                    return {
                        content: [{
                            type: 'text' as const,
                            text: `No ${types.join(', ')} streams were returned for this activity. Check which stream types it records, or request no type to see what is available.`
                        }],
                        isError: true
                    };
                }
                referenceStream = streams[0]!;
            }

            // Summary-only mode: return metadata and statistics without raw data
            // This runs BEFORE downsampling so stats reflect the full activity
            if (summary_only) {
                const jsonArgs: [any, any, any] = format === 'compact'
                    ? [null, undefined, undefined]
                    : [null, null, 2];
                return {
                    content: [{
                        type: 'text' as const,
                        text: JSON.stringify({
                            metadata: {
                                available_types: streams.map(s => s.type),
                                total_points: totalPoints,
                                resolution: referenceStream.resolution,
                                series_type: referenceStream.series_type
                            },
                            statistics: streamStats
                        }, jsonArgs[1], jsonArgs[2])
                    }]
                };
            }

            // Summarize into time buckets if max_points is specified. Without a time stream there
            // are no intervals to measure, so the samples are picked on a uniform grid instead.
            let buckets: TimeBuckets | null = null;
            if (max_points && totalPoints > max_points) {
                originalPoints = totalPoints;
                buckets = bucketStreams(streams, timeStream?.data ?? [], max_points);
                streams = (buckets?.streams as StreamSet | undefined) ?? downsampleStreams(streams, max_points);
                referenceStream = streams[0]!;
                totalPoints = referenceStream.data.length;
                wasDownsampled = true;
            }

            const downsampleInfo = wasDownsampled && {
                downsampled: true,
                original_points: originalPoints,
                ...(buckets && { bucket_seconds: buckets.bucketSeconds, buckets: totalPoints, method: buckets.method })
            };
            const formatData = (stream: BaseStream, data: any[]) => buckets
                ? formatBucketData(stream, data, format)
                : format === 'compact' ? formatStreamDataCompact(stream, data) : formatStreamDataVerbose(stream, data);

            // Special case: return all data in multiple messages if points_per_page is -1
            if (points_per_page === -1) {
                // Calculate optimal chunk size based on format
                const CHUNK_SIZE = calculateOptimalChunkSize(totalPoints, streams.length * (buckets ? 3 : 1), format);
                const numChunks = Math.ceil(totalPoints / CHUNK_SIZE);

                // Return array of messages
                return {
                    content: [
                        // First message with metadata
                        {
                            type: 'text' as const,
                            text: `📊 Activity Stream Data (${totalPoints} points)\n` +
                                  `Will be sent in ${numChunks + 1} messages:\n` +
                                  `1. Metadata and Statistics\n` +
                                  `2-${numChunks + 1}. Stream Data (${CHUNK_SIZE} points per message)\n\n` +
                                  `Message 1/${numChunks + 1}:\n` +
                                  JSON.stringify({
                                      metadata: {
                                          available_types: streams.map(s => s.type),
                                          total_points: totalPoints,
                                          total_chunks: numChunks,
                                          chunk_size: CHUNK_SIZE,
                                          resolution: referenceStream.resolution,
                                          series_type: referenceStream.series_type,
                                          format,
                                          units: {
                                              time: 'seconds',
                                              distance: 'meters',
                                              altitude: 'meters',
                                              velocity_smooth: 'meters_per_second',
                                              heartrate: 'beats_per_minute',
                                              cadence: 'revolutions_per_minute',
                                              watts: 'watts',
                                              temp: 'celsius',
                                              grade_smooth: 'percent',
                                              latlng: '[latitude, longitude]',
                                              moving: buckets ? 'share of time (0 to 1)' : 'boolean'
                                          },
                                          stream_descriptions: {
                                              time: 'Time elapsed from activity start',
                                              distance: 'Cumulative distance from start',
                                              altitude: 'Elevation above sea level',
                                              velocity_smooth: 'Smoothed speed',
                                              heartrate: 'Heart rate',
                                              cadence: 'Pedal/step cadence',
                                              watts: 'Power output',
                                              temp: 'Temperature',
                                              grade_smooth: 'Road grade percentage',
                                              latlng: 'GPS coordinates [latitude, longitude]',
                                              moving: 'Whether athlete was moving'
                                          },
                                          ...downsampleInfo
                                      },
                                      statistics: streamStats
                                  }, format === 'compact' ? undefined : null, format === 'compact' ? undefined : 2)
                        },
                        // Data messages
                        ...Array.from({ length: numChunks }, (_, i) => {
                            const chunkStart = i * CHUNK_SIZE;
                            const chunkEnd = Math.min(chunkStart + CHUNK_SIZE, totalPoints);
                            const streamData: Record<string, any> = { data: {} };

                            // Process each stream for this chunk
                            streams.forEach(stream => {
                                const chunkData = stream.data.slice(chunkStart, chunkEnd);
                                streamData.data[stream.type] = formatData(stream, chunkData);
                            });

                            return {
                                type: 'text' as const,
                                text: `Message ${i + 2}/${numChunks + 1} (points ${chunkStart + 1}-${chunkEnd}):\n` +
                                      JSON.stringify(streamData, format === 'compact' ? undefined : null, format === 'compact' ? undefined : 2)
                            };
                        })
                    ]
                };
            }

            // Regular paginated response
            const totalPages = Math.ceil(totalPoints / points_per_page);

            // Validate page number
            if (page < 1 || page > totalPages) {
                return {
                    content: [{ 
                        type: 'text' as const, 
                        text: `❌ Invalid page number. Please specify a page between 1 and ${totalPages}`
                    }],
                    isError: true
                };
            }

            // Calculate slice indices for pagination
            const startIdx = (page - 1) * points_per_page;
            const endIdx = Math.min(startIdx + points_per_page, totalPoints);

            // Process paginated stream data
            const streamData: Record<string, any> = {
                metadata: {
                    available_types: streams.map(s => s.type),
                    total_points: totalPoints,
                    current_page: page,
                    total_pages: totalPages,
                    points_per_page,
                    points_in_page: endIdx - startIdx,
                    format,
                    units: {
                        time: 'seconds',
                        distance: 'meters',
                        altitude: 'meters',
                        velocity_smooth: 'meters_per_second',
                        heartrate: 'beats_per_minute',
                        cadence: 'revolutions_per_minute',
                        watts: 'watts',
                        temp: 'celsius',
                        grade_smooth: 'percent',
                        latlng: '[latitude, longitude]',
                        moving: buckets ? 'share of time (0 to 1)' : 'boolean'
                    },
                    stream_descriptions: {
                        time: 'Time elapsed from activity start',
                        distance: 'Cumulative distance from start',
                        altitude: 'Elevation above sea level',
                        velocity_smooth: 'Smoothed speed',
                        heartrate: 'Heart rate',
                        cadence: 'Pedal/step cadence',
                        watts: 'Power output',
                        temp: 'Temperature',
                        grade_smooth: 'Road grade percentage',
                        latlng: 'GPS coordinates [latitude, longitude]',
                        moving: 'Whether athlete was moving'
                    },
                    ...downsampleInfo
                },
                statistics: streamStats,
                data: {}
            };

            // Process each stream with pagination
            streams.forEach(stream => {
                const paginatedData = stream.data.slice(startIdx, endIdx);
                streamData.data[stream.type] = formatData(stream, paginatedData);
            });

            return {
                content: [{ 
                    type: 'text' as const, 
                    text: JSON.stringify(streamData, format === 'compact' ? undefined : null, format === 'compact' ? undefined : 2)
                }]
            };
        } catch (error: any) {
            const statusCode = error.response?.status;
            const errorMessage = error.response?.data?.message || error.message;
            
            let userFriendlyError = `❌ Failed to fetch activity streams (${statusCode}): ${errorMessage}\n\n`;
            userFriendlyError += 'This could be because:\n';
            userFriendlyError += '1. The activity ID is invalid\n';
            userFriendlyError += '2. You don\'t have permission to view this activity\n';
            userFriendlyError += '3. The requested stream types are not available\n';
            userFriendlyError += '4. The activity is too old and the streams have been archived';
            
            return {
                content: [{
                    type: 'text' as const,
                    text: userFriendlyError
                }],
                isError: true
            };
        }
    }
};

// --- Time-series helpers shared by the power code here and the bucket code in #103 ------

export interface TimedValue {
    time: number;
    value: number;
}

// A gap longer than this many seconds is a pause even on a densely recorded stream.
const PAUSE_GAP_SECONDS = 10;

// The maintainer decision on #99: a pause is a gap in the time stream longer than 10 s or
// longer than 5 times the median sample interval, whichever is larger. The second half of
// the rule stops the wide spacing of a `low` resolution stream from reading as a stop.
const PAUSE_GAP_MEDIAN_MULTIPLE = 5;

// The rolling window is 30 seconds of elapsed time, not 30 samples (#94).
const NORMALIZED_POWER_WINDOW_SECONDS = 30;

export function medianInterval(points: { time: number }[]): number {
    const intervals: number[] = [];
    for (let i = 1; i < points.length; i++) {
        intervals.push(points[i]!.time - points[i - 1]!.time);
    }
    intervals.sort((a, b) => a - b);
    const middle = Math.floor(intervals.length / 2);
    return intervals.length % 2 === 1
        ? intervals[middle]!
        : (intervals[middle - 1]! + intervals[middle]!) / 2;
}

// Gap length, in seconds, above which the time stream is considered to stop recording.
export function pauseGapLimit(points: { time: number }[]): number {
    return Math.max(PAUSE_GAP_SECONDS, PAUSE_GAP_MEDIAN_MULTIPLE * medianInterval(points));
}

// Normalized power is only as good as the spacing of the points it was built from: at one
// point every ~54 s, as `low` resolution does, the 30-second window is mostly interpolation
// and the value comes out a few percent low. Above this spacing the value is reported as an
// estimate so a caller does not present it as exact (#99, point 3).
const NORMALIZED_POWER_ESTIMATE_INTERVAL_SECONDS = 5;

export function isNormalizedPowerEstimated(timeData?: number[]): boolean {
    if (!timeData || timeData.length < 2) return false;
    const points = timeData
        .filter(time => Number.isFinite(time))
        .sort((a, b) => a - b)
        .map(time => ({ time }));
    if (points.length < 2) return false;
    return medianInterval(points) > NORMALIZED_POWER_ESTIMATE_INTERVAL_SECONDS;
}

// Split a time-ordered series into the segments between pauses. Nothing is interpolated
// across a pause and the seconds inside one are dropped from the result, so a cafe stop
// cannot pull an average down. Measured zeros are ordinary samples and stay where they are.
export function splitAtPauses<T extends { time: number }>(
    points: T[],
    gapLimit: number = pauseGapLimit(points)
): T[][] {
    const segments: T[][] = [];
    let current: T[] = [];
    for (const point of points) {
        const previous = current[current.length - 1];
        if (previous !== undefined && point.time - previous.time > gapLimit) {
            segments.push(current);
            current = [];
        }
        current.push(point);
    }
    if (current.length > 0) segments.push(current);
    return segments;
}

// One sample per second by linear interpolation inside a single segment. Linear is what the
// maintainer decision on #99 allows, and only inside a segment: on a stream already at 1 Hz
// the result is the recorded samples themselves, so no value is invented where the device
// recorded one.
export function resampleSegmentTo1Hz(segment: TimedValue[]): number[] {
    const samples: number[] = [];
    if (segment.length === 0) return samples;
    if (segment.length === 1) return [segment[0]!.value];

    const start = Math.ceil(segment[0]!.time);
    const end = Math.floor(segment[segment.length - 1]!.time);
    let cursor = 0;
    for (let second = start; second <= end; second++) {
        while (cursor < segment.length - 2 && segment[cursor + 1]!.time < second) cursor++;
        const before = segment[cursor]!;
        const after = segment[cursor + 1]!;
        if (after.time === before.time) {
            samples.push(before.value);
            continue;
        }
        const ratio = (second - before.time) / (after.time - before.time);
        samples.push(before.value + (after.value - before.value) * ratio);
    }
    return samples;
}

// Normalized power: the fourth-power mean of the 30-second rolling average. The window is
// 30 seconds of elapsed time, so a low or medium resolution stream no longer stretches it
// into a longer interval (#94). A window never spans a pause: the seconds inside one are
// left out rather than filled with 0 W, per the maintainer decision on #99. Returns null
// when the time stream is missing or no segment is long enough to hold a full window, so
// callers leave the value out instead of reporting a number built from a partial one.
export function calculateNormalizedPower(powerData: number[], timeData?: number[]): number | null {
    if (powerData.length === 0) return null;
    if (!timeData || timeData.length !== powerData.length) return null;

    const points: TimedValue[] = powerData
        .map((power, index) => ({ value: power, time: timeData[index]! }))
        .filter(point => Number.isFinite(point.value) && Number.isFinite(point.time))
        .sort((a, b) => a.time - b.time);
    if (points.length < 2) return null;

    const fourthPowers: number[] = [];
    for (const segment of splitAtPauses(points)) {
        const series = resampleSegmentTo1Hz(segment);
        let sum = 0;
        for (let i = 0; i < series.length; i++) {
            sum += series[i]!;
            if (i >= NORMALIZED_POWER_WINDOW_SECONDS) {
                sum -= series[i - NORMALIZED_POWER_WINDOW_SECONDS]!;
            }
            if (i >= NORMALIZED_POWER_WINDOW_SECONDS - 1) {
                fourthPowers.push(Math.pow(sum / NORMALIZED_POWER_WINDOW_SECONDS, 4));
            }
        }
    }
    if (fourthPowers.length === 0) return null;

    const average = fourthPowers.reduce((a, b) => a + b, 0) / fourthPowers.length;
    return Math.round(Math.pow(average, 0.25));
}

// --- Time buckets (#103) ----------------------------------------------------------------

export interface BucketSummary {
    avg: number;
    min: number;
    max: number;
}

export interface TimeBuckets {
    streams: BaseStream[];
    bucketSeconds: number;
    method: string;
}

// Decimals that make sense per stream; every other digit only costs tokens.
const BUCKET_DECIMALS: Record<string, number> = {
    heartrate: 0, watts: 0, cadence: 0, latlng: 5, moving: 2
};

function roundTo(value: number, decimals: number): number {
    return Number(value.toFixed(decimals));
}

// Split the recording into at most maxPoints equal time intervals, shared by every stream, and
// summarize each stream per interval. A second counts as the interval [s, s + 1), so 3600
// samples at 1 Hz are 3600 seconds. Averages are taken over the 1 Hz series that normalized
// power uses, which weights every sample by time. A pause adds no values, so a bucket inside
// one is null. Returns null without a usable time stream.
export function bucketStreams(streams: BaseStream[], timeData: number[], maxPoints: number): TimeBuckets | null {
    const times = timeData.filter(time => Number.isFinite(time)).sort((a, b) => a - b);
    if (times.length < 2) return null;

    const start = times[0]!;
    const duration = times[times.length - 1]! - start + 1;
    const count = Math.max(1, Math.min(maxPoints, Math.floor(duration)));
    const width = duration / count;
    const gapLimit = pauseGapLimit(times.map(time => ({ time })));
    const bucketOf = (time: number) => Math.min(count - 1, Math.floor((time - start) / width));

    const summarize = (stream: BaseStream): any[] => {
        if (stream.type === 'time') {
            return Array.from({ length: count }, (_, i) => roundTo(start + i * width, 1));
        }
        const decimals = BUCKET_DECIMALS[stream.type] ?? 1;
        // A stream of a different length is scaled onto the time stream, as in downsampleStreams
        const scale = stream.data.length > 1 ? (times.length - 1) / (stream.data.length - 1) : 0;
        const points = stream.data
            .map((value, i) => ({ time: times[Math.round(i * scale)]!, value }))
            .filter(point => point.value !== null && point.value !== undefined);

        if (stream.type === 'latlng') {
            // The recorded point closest to the middle: averaging coordinates cuts corners
            const nearest: ({ time: number; value: [number, number] } | null)[] = Array(count).fill(null);
            for (const point of points) {
                const i = bucketOf(point.time);
                const middle = start + (i + 0.5) * width;
                const best = nearest[i];
                if (!best || Math.abs(point.time - middle) < Math.abs(best.time - middle)) nearest[i] = point;
            }
            return nearest.map(point => point && point.value.map(degrees => roundTo(degrees, decimals)));
        }

        const cells = Array.from({ length: count }, () => ({ sum: 0, seconds: 0, min: Infinity, max: -Infinity, last: 0 }));
        for (const segment of splitAtPauses(points.map(p => ({ time: p.time, value: Number(p.value) })), gapLimit)) {
            const firstSecond = segment.length === 1 ? segment[0]!.time : Math.ceil(segment[0]!.time);
            resampleSegmentTo1Hz(segment).forEach((value, i) => {
                const cell = cells[bucketOf(firstSecond + i)]!;
                cell.sum += value;
                cell.seconds++;
                cell.min = Math.min(cell.min, value);
                cell.max = Math.max(cell.max, value);
                cell.last = value;
            });
            // Recorded samples between two whole seconds still count as extremes
            for (const { time, value } of segment) {
                const cell = cells[bucketOf(time)]!;
                cell.min = Math.min(cell.min, value);
                cell.max = Math.max(cell.max, value);
            }
        }
        return cells.map(cell => {
            if (cell.seconds === 0) return null;
            if (stream.type === 'distance') return roundTo(cell.last, decimals);
            const avg = roundTo(cell.sum / cell.seconds, decimals);
            if (stream.type === 'moving') return avg;
            return { avg, min: roundTo(cell.min, decimals), max: roundTo(cell.max, decimals) };
        });
    };

    return {
        streams: streams.map(stream => ({ ...stream, data: summarize(stream) })),
        bucketSeconds: roundTo(width, 2),
        method: 'Item i covers the same time interval in every stream. time: start of the bucket; distance: value at ' +
            'the end of the bucket; latlng: recorded point closest to the middle; moving: share of time moving; other ' +
            `streams: time-weighted avg, min and max. Pauses (gaps longer than ${roundTo(gapLimit, 1)} s) are excluded; ` +
            'null means no data in the bucket.'
    };
}

// Compact output keeps one array per statistic; verbose output formats every value.
export function formatBucketData(stream: BaseStream, data: any[], format: 'compact' | 'verbose'): any {
    const hasSummary = !['time', 'distance', 'latlng', 'moving'].includes(stream.type);
    if (format === 'compact') {
        if (!hasSummary) return data;
        const column = (key: keyof BucketSummary) => data.map((bucket: BucketSummary | null) => bucket && bucket[key]);
        return { avg: column('avg'), min: column('min'), max: column('max') };
    }
    const formatValue = (value: any) => formatStreamDataVerbose(stream, [value])[0];
    return data.map(bucket => {
        if (bucket === null || !hasSummary) return bucket === null ? null : formatValue(bucket);
        return { avg: formatValue(bucket.avg), min: formatValue(bucket.min), max: formatValue(bucket.max) };
    });
}
