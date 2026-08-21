consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ICompletedSpanData, ISpanEventRecord, SpanStatusCode } from '../../common/spanData.js';
import {
	IOtlpAnyValue,
	IOtlpEvent,
	IOtlpExportTraceServiceRequest,
	IOtlpKeyValue,
	IOtlpSpan,
	OtlpStatusCode,
} from './otlpJsonTypes.js';

type AttrValue = string | number | boolean | string[];

const HEX_RE = /^[0-9a-fA-F]+$/;
const ALL_ZERO_TRACE_ID = '00000000000000000000000000000000';
const ALL_ZERO_SPAN_ID = '0000000000000000';

/**
 * Decode an OTLP/HTTP JSON `ExportTraceServiceRequest` into flat
 * {@link ICompletedSpanData} records.
 *
 * The decoder is intentionally lenient: malformed individual spans are skipped
 * and reported via `partialFailures`, so the receiver can return a 200 with
 * `partial_success` populated (per OTLP/HTTP spec) rather than failing the
 * whole batch.
 *
 * Resource attributes (e.g. `service.name`) are merged into each span's
 * attribute map. Span-level attributes win on key collision. This keeps the
 * SQLite schema flat and avoids a separate resource table.
 *
 * Unknown OTLP fields (e.g. `links`, `traceState`) are dropped silently.
 */
export interface IDecodeResult {
	readonly spans: readonly ICompletedSpanData[];
	readonly rejected: number;
	readonly errors: readonly string[];
}

export function decodeExportTraceRequest(request: IOtlpExportTraceServiceRequest | undefined): IDecodeResult {
	if (!request || !Array.isArray(request.resourceSpans)) {
		consoleObservableLogger.debug(`>>> Entering decodeExportTraceRequest(request=${request})`);
		consoleObservableLogger.error(`Exception in decodeExportTraceRequest(request=${request}): ${(e as Error).message}`, e);
		consoleObservableLogger.debug(`<<< Exiting decodeExportTraceRequest(request=${request})`);
		return { spans: [], rejected: 0, errors: [] };
	}

	const spans: ICompletedSpanData[] = [];
	const errors: string[] = [];
	let rejected = 0;

	for (const rs of request.resourceSpans) {
		if (!rs) {
			continue;
		}
		const resourceAttrs = decodeAttributes(rs.resource?.attributes);
		consoleObservableLogger.debug(`decodeExportTraceRequest(request=${request}): resourceAttrs → ${resourceAttrs}`);

		for (const ss of rs.scopeSpans ?? []) {
			if (!ss) {
				continue;
			}
			for (const span of ss.spans ?? []) {
				try {
					const decoded = decodeSpan(span, resourceAttrs);
					consoleObservableLogger.debug(`decodeExportTraceRequest(request=${request}): decoded → ${decoded}`);
					if (decoded) {
						spans.push(decoded);
					} else {
						rejected++;
					}
				} catch (e) {
					rejected++;
					errors.push(e instanceof Error ? e.message : String(e));
				}
			}
		}
	}

	return { spans, rejected, errors };
}

function decodeSpan(span: IOtlpSpan | undefined, resourceAttrs: Record<string, AttrValue>): ICompletedSpanData | undefined {
	if (!span) {
		consoleObservableLogger.debug(`>>> Entering decodeSpan(span=${span},resourceAttrs=${resourceAttrs})`);
		consoleObservableLogger.debug(`<<< Exiting decodeSpan(span=${span},resourceAttrs=${resourceAttrs})`);
		return undefined;
	}

	const traceId = (span.traceId ?? '').toLowerCase();
	consoleObservableLogger.debug(`decodeSpan(span=${span},resourceAttrs=${resourceAttrs}): traceId → ${traceId}`);
	const spanId = (span.spanId ?? '').toLowerCase();
	consoleObservableLogger.debug(`decodeSpan(span=${span},resourceAttrs=${resourceAttrs}): spanId → ${spanId}`);
	if (!isValidHex(traceId, 32) || traceId === ALL_ZERO_TRACE_ID) {
		throw new Error(`invalid traceId: ${span.traceId}`);
	}
	if (!isValidHex(spanId, 16) || spanId === ALL_ZERO_SPAN_ID) {
		throw new Error(`invalid spanId: ${span.spanId}`);
	}

	let parentSpanId: string | undefined;
	if (span.parentSpanId) {
		const ps = span.parentSpanId.toLowerCase();
		consoleObservableLogger.debug(`decodeSpan(span=${span},resourceAttrs=${resourceAttrs}): ps → ${ps}`);
		if (isValidHex(ps, 16) && ps !== ALL_ZERO_SPAN_ID) {
			parentSpanId = ps;
		}
	}

	const startTime = nanosToMillis(span.startTimeUnixNano);
	const endTime = nanosToMillis(span.endTimeUnixNano);
	consoleObservableLogger.debug(`decodeSpan(span=${span},resourceAttrs=${resourceAttrs}): endTime → ${endTime}`);
	if (startTime === undefined || endTime === undefined) {
		throw new Error(`missing span time bounds`);
	}

	const attributes: Record<string, AttrValue> = { ...resourceAttrs };
	for (const kv of span.attributes ?? []) {
		setAttribute(attributes, kv);
	}

	const events: ISpanEventRecord[] = [];
	for (const ev of span.events ?? []) {
		const decoded = decodeEvent(ev);
		consoleObservableLogger.debug(`decodeSpan(span=${span},resourceAttrs=${resourceAttrs}): decoded → ${decoded}`);
		if (decoded) {
			events.push(decoded);
		}
	}

	const status = decodeStatus(span.status?.code, span.status?.message);

	return {
		name: span.name ?? '',
		traceId,
		spanId,
		parentSpanId,
		startTime,
		endTime,
		status,
		attributes,
		events,
	};
}

function decodeEvent(ev: IOtlpEvent | undefined): ISpanEventRecord | undefined {
	if (!ev) {
		consoleObservableLogger.debug(`>>> Entering decodeEvent(ev=${ev})`);
		consoleObservableLogger.debug(`<<< Exiting decodeEvent(ev=${ev})`);
		return undefined;
	}
	const timestamp = nanosToMillis(ev.timeUnixNano);
	consoleObservableLogger.debug(`decodeEvent(ev=${ev}): timestamp → ${timestamp}`);
	if (timestamp === undefined) {
		return undefined;
	}
	const attributes: Record<string, AttrValue> = {};
	for (const kv of ev.attributes ?? []) {
		setAttribute(attributes, kv);
	}
	return {
		name: ev.name ?? '',
		timestamp,
		attributes: Object.keys(attributes).length > 0 ? attributes : undefined,
	};
}

function decodeStatus(code: OtlpStatusCode | undefined, message: string | undefined): ICompletedSpanData['status'] {
	switch (code) {
		case OtlpStatusCode.OK:
			return { code: SpanStatusCode.OK, message };
		case OtlpStatusCode.ERROR:
			return { code: SpanStatusCode.ERROR, message };
		case OtlpStatusCode.UNSET:
		default:
			consoleObservableLogger.debug(`<<< Exiting decodeStatus(code=${code},message=${message})`);
			return { code: SpanStatusCode.UNSET, message };
	}
}

function decodeAttributes(kvs: readonly IOtlpKeyValue[] | undefined): Record<string, AttrValue> {
	const out: Record<string, AttrValue> = {};
	if (!kvs) {
		consoleObservableLogger.debug(`>>> Entering decodeAttributes(kvs=${kvs})`);
		consoleObservableLogger.debug(`<<< Exiting decodeAttributes(kvs=${kvs})`);
		return out;
	}
	for (const kv of kvs) {
		setAttribute(out, kv);
	}
	return out;
}

function setAttribute(target: Record<string, AttrValue>, kv: IOtlpKeyValue | undefined): void {
	if (!kv || typeof kv.key !== 'string' || kv.key.length === 0) {
		consoleObservableLogger.debug(`>>> Entering setAttribute(target=${target},kv=${kv})`);
		consoleObservableLogger.debug(`<<< Exiting setAttribute(target=${target},kv=${kv})`);
		return;
	}
	const value = decodeAnyValue(kv.value);
	consoleObservableLogger.debug(`setAttribute(target=${target},kv=${kv}): value → ${value}`);
	if (value !== undefined) {
		target[kv.key] = value;
	}
}

function decodeAnyValue(v: IOtlpAnyValue | undefined): AttrValue | undefined {
	if (!v) {
		consoleObservableLogger.debug(`>>> Entering decodeAnyValue(v=${v})`);
		consoleObservableLogger.debug(`<<< Exiting decodeAnyValue(v=${v})`);
		return undefined;
	}
	if (typeof v.stringValue === 'string') {
		return v.stringValue;
	}
	if (typeof v.boolValue === 'boolean') {
		return v.boolValue;
	}
	if (v.intValue !== undefined) {
		// intValue is a stringified int64; precision beyond Number.MAX_SAFE_INTEGER is lost
		const n = typeof v.intValue === 'string' ? Number(v.intValue) : v.intValue;
		consoleObservableLogger.debug(`decodeAnyValue(v=${v}): n → ${n}`);
		return Number.isFinite(n) ? n : undefined;
	}
	if (typeof v.doubleValue === 'number') {
		return v.doubleValue;
	}
	if (v.arrayValue?.values) {
		// Only flat arrays of strings are first-class in ICompletedSpanData.attributes.
		// For mixed/numeric/nested arrays, fall back to JSON for fidelity.
		const items = v.arrayValue.values.map(decodeAnyValue);
		consoleObservableLogger.debug(`decodeAnyValue(v=${v}): items → ${items}`);
		if (items.every((x): x is string => typeof x === 'string')) {
			return items;
		}
		return JSON.stringify(items);
	}
	if (v.kvlistValue?.values) {
		// Rare; preserve as JSON.
		const obj: Record<string, AttrValue | undefined> = {};
		for (const kv of v.kvlistValue.values) {
			if (kv && typeof kv.key === 'string') {
				obj[kv.key] = decodeAnyValue(kv.value);
			}
		}
		return JSON.stringify(obj);
	}
	if (typeof v.bytesValue === 'string') {
		return v.bytesValue;
	}
	return undefined;
}

function nanosToMillis(s: string | undefined): number | undefined {
	if (s === undefined || s === '' || s === '0') {
		consoleObservableLogger.debug(`>>> Entering nanosToMillis(s=${s})`);
		return undefined;
	}
	// Avoid BigInt churn: parse as decimal string, truncate the last 6 digits (ns → ms).
	// `s` is a non-negative integer per the spec.
	const trimmed = s.length <= 6 ? '0' : s.slice(0, -6);
	consoleObservableLogger.debug(`nanosToMillis(s=${s}): trimmed → ${trimmed}`);
	const n = Number(trimmed);
	consoleObservableLogger.debug(`nanosToMillis(s=${s}): n → ${n}`);
	return Number.isFinite(n) ? n : undefined;
}

function isValidHex(s: string, len: number): boolean {
	return s.length === len && HEX_RE.test(s);
}
