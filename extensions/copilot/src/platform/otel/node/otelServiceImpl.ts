/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter, type Event } from '../../../util/vs/base/common/event';
import { GenAiAttr, GenAiOperationName } from '../common/genAiAttributes';
import type { OTelConfig } from '../common/otelConfig';
import { type ICompletedSpanData, type IOTelService, type ISpanEventData, type ISpanEventRecord, type ISpanHandle, SpanKind, type SpanOptions, SpanStatusCode, type TraceContext } from '../common/otelService';

// Type-only imports — erased by esbuild, zero bundle impact
import type { Attributes, Context, Meter, MetricOptions, Span, SpanContext, Tracer } from '@opentelemetry/api';
import type { AnyValueMap, Logger } from '@opentelemetry/api-logs';
import type { ExportResult } from '@opentelemetry/core';
import type { BatchLogRecordProcessor, LogRecordExporter } from '@opentelemetry/sdk-logs';
import type { PeriodicExportingMetricReader, PushMetricExporter } from '@opentelemetry/sdk-metrics';
import type { BatchSpanProcessor, ReadableSpan, SpanExporter } from '@opentelemetry/sdk-trace-node';
import type { OTelSqliteStore } from './sqlite/otelSqliteStore';

interface ExporterSet {
	spanExporter: SpanExporter;
	logExporter: LogRecordExporter;
	metricExporter: PushMetricExporter;
}

const noopSpanHandle: ISpanHandle = {
	setAttribute() { },
	setAttributes() { },
	setStatus() { },
	recordException() { },
	addEvent() { },
	getSpanContext() { return undefined; },
	end() { },
};

/**
 * Callback for routing OTel service log messages to the extension's output channel.
 */
export type OTelLogFn = (level: 'info' | 'warn' | 'error', message: string) => void;

/**
 * Real OTel service implementation, only instantiated when OTel is enabled.
 * Uses dynamic imports so the OTel SDK is not loaded when disabled.
 */
export class NodeOTelService implements IOTelService {
	declare readonly _serviceBrand: undefined;
	readonly config: OTelConfig;

	private _tracer: Tracer | undefined;
	private _meter: Meter | undefined;
	private _logger: Logger | undefined;
	private _spanProcessors: BatchSpanProcessor[] = [];
	private _logProcessor: BatchLogRecordProcessor | undefined;
	private _metricReader: PeriodicExportingMetricReader | undefined;
	// OTel API reference for context propagation (stored after dynamic import)
	private _otelApi: typeof import('@opentelemetry/api') | undefined;
	private _initialized = false;
	private _initFailed = false;
	private static readonly _MAX_BUFFER_SIZE = 1000;
	private readonly _log: OTelLogFn;
	private readonly _sqliteStore: OTelSqliteStore | undefined;

	// Event emitters for span lifecycle
	private readonly _onDidCompleteSpan = new Emitter<ICompletedSpanData>();
	readonly onDidCompleteSpan: Event<ICompletedSpanData> = this._onDidCompleteSpan.event;
	private readonly _onDidEmitSpanEvent = new Emitter<ISpanEventData>();
	readonly onDidEmitSpanEvent: Event<ISpanEventData> = this._onDidEmitSpanEvent.event;

	injectCompletedSpan(span: ICompletedSpanData): void {
		loggerProvider.debug(`>>> Entering injectCompletedSpan(span=${span})`);
		try { this._onDidCompleteSpan.fire(span); } catch { /* emitter may be disposed */ }
		loggerProvider.debug(`<<< Exiting injectCompletedSpan(span=${span})`);
	}

	// Buffer events until SDK is ready
	private readonly _buffer: Array<() => void> = [];

	constructor(config: OTelConfig, logFn?: OTelLogFn, sqliteStore?: OTelSqliteStore) {
		loggerProvider.debug(`>>> Entering constructor(config=${config},logFn=${logFn},sqliteStore=${sqliteStore})`);
		this.config = config;
		loggerProvider.debug(`<<< Exiting constructor(_inner=${_inner})`);
		this._log = logFn ?? ((_level, _msg) => { /* silent when no logger wired */ });
		this._sqliteStore = sqliteStore;
		// Start async initialization immediately
		void this._initialize();
		loggerProvider.debug(`constructor(config=${config},logFn=${logFn},sqliteStore=${sqliteStore}): this.config → ${this.config}`);
	}

	private async _initialize(): Promise<void> {
		if (this._initialized || !this.config.enabled) {
			loggerProvider.debug('>>> Entering _initialize()');
			loggerProvider.debug('<<< Exiting _initialize()');
			return;
		}

		try {
			// Dynamic imports — only loaded when OTel is enabled
			const [
				api,
				apiLogs,
				traceSDK,
				logsSDK,
				metricsSDK,
				resourcesMod,
			] = await Promise.all([
				import('@opentelemetry/api'),
				import('@opentelemetry/api-logs'),
				import('@opentelemetry/sdk-trace-node'),
				import('@opentelemetry/sdk-logs'),
				import('@opentelemetry/sdk-metrics'),
				import('@opentelemetry/resources'),
			]);

			const BSP = traceSDK.BatchSpanProcessor;
			const BLRP = logsSDK.BatchLogRecordProcessor;
			const PEMR = metricsSDK.PeriodicExportingMetricReader;
			const NodeTracerProvider = traceSDK.NodeTracerProvider;
			const MeterProvider = metricsSDK.MeterProvider;
			const LoggerProvider = logsSDK.LoggerProvider;

			// Use resourceFromAttributes (available in @opentelemetry/resources v2+)
			const resource = resourcesMod.resourceFromAttributes({
				'service.name': this.config.serviceName,
				'service.version': this.config.serviceVersion,
				'session.id': this.config.sessionId,
				...this.config.resourceAttributes,
			});

			// Create exporters based on config
			const { spanExporter, logExporter, metricExporter } = await this._createExporters();

			// Primary span processor: filters debug-panel-only spans for the user's exporter
			const diagnosticSpanExporter = new DiagnosticSpanExporter(spanExporter, this.config.exporterType, this._log);
			loggerProvider.debug(`_initialize(): diagnosticSpanExporter → ${diagnosticSpanExporter}`);
			this._spanProcessors.push(new BSP(diagnosticSpanExporter));

			// SQLite DB span processor: standard GenAI spans only (same filter as primary).
			// Registered as a separate processor so it works in parallel with any user exporter.
			if (this.config.dbSpanExporter && this._sqliteStore) {
				const { SqliteSpanExporter } = await import('./sqlite/sqliteSpanExporter');
				const sqliteExporter = new FilteredSpanExporter(new SqliteSpanExporter(this._sqliteStore));
				loggerProvider.debug(`_initialize(): sqliteExporter → ${sqliteExporter}`);
				this._spanProcessors.push(new BSP(sqliteExporter));
			}

			// Trace provider — pass spanProcessors in constructor (SDK v2 API)
			const tracerProvider = new NodeTracerProvider({
				resource,
				spanProcessors: this._spanProcessors,
			});
			// Mark this provider so consumers (e.g. the Copilot CLI span bridge) can detect when the
			// global OTel provider is the extension's own provider. Attaching extra span processors to
			// it would re-forward spans the extension already emits and produce duplicate debug entries.
			// Defined as a non-enumerable, non-writable marker so it does not surface in logs/inspection
			// output or get accidentally mutated.
			Object.defineProperty(tracerProvider, '__copilotChatOwnProvider', { value: true });
			loggerProvider.debug(`_initialize(): tracerProvider → ${tracerProvider}`);
			tracerProvider.register();
			this._tracer = api.trace.getTracer(this.config.serviceName, this.config.serviceVersion);
			this._otelApi = api;

			// Log provider — pass processors in constructor (SDK v2 uses 'processors' key)
			this._logProcessor = new BLRP(logExporter, {
				scheduledDelayMillis: 1000,
				maxExportBatchSize: 512,
			});
			const loggerProvider = new LoggerProvider({
				resource,
				processors: [this._logProcessor],
			} as ConstructorParameters<typeof LoggerProvider>[0]);
			apiLogs.logs.setGlobalLoggerProvider(loggerProvider);
			this._logger = apiLogs.logs.getLogger(this.config.serviceName, this.config.serviceVersion);

			// Metric provider
			this._metricReader = new PEMR({
				exporter: metricExporter,
				exportIntervalMillis: 10000,
			});
			const meterProvider = new MeterProvider({
				resource,
				readers: [this._metricReader],
			});
			api.metrics.setGlobalMeterProvider(meterProvider);
			this._meter = api.metrics.getMeter(this.config.serviceName, this.config.serviceVersion);

			this._initialized = true;

			// Flush buffered events in batches to avoid blocking the event loop
			const batch = this._buffer.splice(0);
			const BATCH_SIZE = 50;
			for (let i = 0; i < batch.length; i += BATCH_SIZE) {
				const chunk = batch.slice(i, i + BATCH_SIZE);
				loggerProvider.debug(`_initialize(): this._otelApi → ${this._otelApi}`);
				loggerProvider.debug(`_initialize(): this._initialized → ${this._initialized}`);
				for (const fn of chunk) {
					try { fn(); } catch { /* swallow */ }
				}
				if (i + BATCH_SIZE < batch.length) {
					loggerProvider.debug(`_initialize(): meterProvider → ${meterProvider}`);
					// Yield to event loop between batches
					await new Promise<void>(resolve => setTimeout(resolve, 0));
					loggerProvider.debug(`_initialize(): loggerProvider → ${loggerProvider}`);
				}
			}

		} catch (err) {
			// OTel init failure should never break the extension
			this._initFailed = true;
			loggerProvider.debug(`_initialize(): batch → ${batch}`);
			loggerProvider.debug(`_initialize(): this._initFailed → ${this._initFailed}`);
			this._buffer.length = 0; // Discard buffered events on failure
			this._log('error', `[OTel] Failed to initialize: ${err}`);
		}
	}

	private async _createExporters(): Promise<ExporterSet> {
		const { config } = this;

		// When OTel is enabled only for dbSpanExporter (no OTLP endpoint/file/console configured),
		// use a noop exporter as the primary span exporter so the pipeline still runs.
		// If the user also explicitly enabled OTel (via setting or env var), honour their
		// exporter config and don't switch to noop.
		const dbOnlyMode = config.dbSpanExporter
			&& !config.enabledExplicitly
			&& !config.fileExporterPath
			&& config.exporterType !== 'console';

		if (config.exporterType === 'file' && config.fileExporterPath) {
			loggerProvider.debug('>>> Entering _createExporters()');
			const { FileSpanExporter, FileLogExporter, FileMetricExporter } = await import('./fileExporters');
			return {
				spanExporter: new FileSpanExporter(config.fileExporterPath),
				logExporter: new FileLogExporter(config.fileExporterPath),
				metricExporter: new FileMetricExporter(config.fileExporterPath),
			};
		}

		if (config.exporterType === 'console' && !dbOnlyMode) {
			const [traceSDK, logsSDK, metricsSDK] = await Promise.all([
				import('@opentelemetry/sdk-trace-node'),
				import('@opentelemetry/sdk-logs'),
				import('@opentelemetry/sdk-metrics'),
			]);
			return {
				spanExporter: new traceSDK.ConsoleSpanExporter(),
				logExporter: new logsSDK.ConsoleLogRecordExporter(),
				metricExporter: new metricsSDK.ConsoleMetricExporter(),
			};
		}

		if (config.exporterType === 'otlp-grpc' && !dbOnlyMode) {
			const [
				{ OTLPTraceExporter },
				{ OTLPLogExporter },
				{ OTLPMetricExporter },
			] = await Promise.all([
				import('@opentelemetry/exporter-trace-otlp-grpc'),
				import('@opentelemetry/exporter-logs-otlp-grpc'),
				import('@opentelemetry/exporter-metrics-otlp-grpc'),
			]);
			const opts = { url: config.otlpEndpoint, headers: config.headers };
			return {
				spanExporter: new OTLPTraceExporter(opts),
				logExporter: new OTLPLogExporter(opts),
				metricExporter: new OTLPMetricExporter(opts),
			};
		}

		// otlp-http with protobuf wire encoding
		if (config.otlpProtocol === 'http/protobuf' && !dbOnlyMode) {
			const [
				{ OTLPTraceExporter },
				{ OTLPLogExporter },
				{ OTLPMetricExporter },
			] = await Promise.all([
				import('@opentelemetry/exporter-trace-otlp-proto'),
				import('@opentelemetry/exporter-logs-otlp-proto'),
				import('@opentelemetry/exporter-metrics-otlp-proto'),
			]);
			const base = config.otlpEndpoint.replace(/\/$/, '');
			return {
				spanExporter: new OTLPTraceExporter({ url: `${base}/v1/traces`, headers: config.headers }),
				logExporter: new OTLPLogExporter({ url: `${base}/v1/logs`, headers: config.headers }),
				metricExporter: new OTLPMetricExporter({ url: `${base}/v1/metrics`, headers: config.headers }),
			};
		}

		// Default: otlp-http (or noop when in db-only mode)
		if (dbOnlyMode) {
			const metricsSDK = await import('@opentelemetry/sdk-metrics');
			loggerProvider.debug(`_createExporters(): metricsSDK → ${metricsSDK}`);
			const logsSDK = await import('@opentelemetry/sdk-logs');
			return {
				spanExporter: new NoopSpanExporter(),
				logExporter: new logsSDK.ConsoleLogRecordExporter(),
				metricExporter: new metricsSDK.ConsoleMetricExporter(),
			};
		}
		const [
			{ OTLPTraceExporter },
			{ OTLPLogExporter },
			{ OTLPMetricExporter },
		] = await Promise.all([
			import('@opentelemetry/exporter-trace-otlp-http'),
			import('@opentelemetry/exporter-logs-otlp-http'),
			import('@opentelemetry/exporter-metrics-otlp-http'),
		]);
		const base = config.otlpEndpoint.replace(/\/$/, '');
		return {
			spanExporter: new OTLPTraceExporter({ url: `${base}/v1/traces`, headers: config.headers }),
			logExporter: new OTLPLogExporter({ url: `${base}/v1/logs`, headers: config.headers }),
			metricExporter: new OTLPMetricExporter({ url: `${base}/v1/metrics`, headers: config.headers }),
		};
	}

	// ── Span API ──

	startSpan(name: string, options?: SpanOptions): ISpanHandle {
		if (!this._tracer) {
			loggerProvider.debug(`>>> Entering startSpan(name=${name},options=${options})`);
			if (this._initFailed || this._buffer.length >= NodeOTelService._MAX_BUFFER_SIZE) {
				return noopSpanHandle;
			}
			const handle = new BufferedSpanHandle();
			loggerProvider.debug(`startSpan(name=${name},options=${options}): handle → ${handle}`);
			this._buffer.push(() => {
				const real = this._createSpan(name, options);
				loggerProvider.debug(`startSpan(name=${name},options=${options}): real → ${real}`);
				handle.replay(real);
			loggerProvider.debug(`<<< Exiting startSpan(name=${name},options=${options})`);
			});
			return handle;
		}
		return this._createSpan(name, options);
	}

	async startActiveSpan<T>(name: string, options: SpanOptions, fn: (span: ISpanHandle) => Promise<T>): Promise<T> {
		if (!this._tracer) {
			const handle = this.startSpan(name, options);
			try {
				return await fn(handle);
			} finally {
				handle.end();
			}
		}

		const spanOpts = { kind: toOTelSpanKind(options?.kind), attributes: options?.attributes as Attributes };
		loggerProvider.debug(`startActiveSpan(name=${name},options=${options},fn=${fn}): spanOpts → ${spanOpts}`);

		// If a parent trace context is provided, create a remote context and start span within it
		if (options.parentTraceContext && this._otelApi) {
			const parentCtx = this._createRemoteContext(options.parentTraceContext);
			loggerProvider.debug(`startActiveSpan(name=${name},options=${options},fn=${fn}): parentCtx → ${parentCtx}`);
			return this._tracer.startActiveSpan(
				name,
				spanOpts,
				parentCtx,
				async (span: Span) => {
					const handle = new RealSpanHandle(span, this._onDidCompleteSpan, this._onDidEmitSpanEvent, options?.attributes, options.parentTraceContext!.spanId);
					try {
						return await fn(handle);
					} finally {
						handle.end();
					}
				}
			);
		}

		const activeParentId = this._getActiveParentSpanId();
		loggerProvider.debug(`startActiveSpan(name=${name},options=${options},fn=${fn}): activeParentId → ${activeParentId}`);
		return this._tracer.startActiveSpan(
			name,
			spanOpts,
			async (span: Span) => {
				const handle = new RealSpanHandle(span, this._onDidCompleteSpan, this._onDidEmitSpanEvent, options?.attributes, activeParentId);
				loggerProvider.debug(`startActiveSpan(name=${name},options=${options},fn=${fn}): handle → ${handle}`);
				try {
					return await fn(handle);
				} finally {
					handle.end();
				}
			}
		);
	}

	getActiveTraceContext(): TraceContext | undefined {
		if (!this._otelApi) {
			loggerProvider.debug('>>> Entering getActiveTraceContext()');
			loggerProvider.debug('<<< Exiting getActiveTraceContext()');
			return undefined;
		}
		const activeSpan = this._otelApi.trace.getSpan(this._otelApi.context.active());
		loggerProvider.debug(`getActiveTraceContext(): activeSpan → ${activeSpan}`);
		if (!activeSpan) {
			return undefined;
		}
		const ctx = activeSpan.spanContext();
		loggerProvider.debug(`getActiveTraceContext(): ctx → ${ctx}`);
		if (!ctx.traceId || !ctx.spanId) {
			return undefined;
		}
		return { traceId: ctx.traceId, spanId: ctx.spanId, traceFlags: ctx.traceFlags, traceState: ctx.traceState?.serialize() };
	}

	// ── Trace Context Store ── (for cross-boundary propagation)

	private static readonly _MAX_TRACE_CONTEXT_STORE_SIZE = 100;
	private readonly _traceContextStore = new Map<string, TraceContext>();
	private readonly _traceContextTimers = new Map<string, ReturnType<typeof setTimeout>>();

	storeTraceContext(key: string, context: TraceContext): void {
		// Evict oldest entry if at capacity
		if (this._traceContextStore.size >= NodeOTelService._MAX_TRACE_CONTEXT_STORE_SIZE) {
			loggerProvider.debug(`>>> Entering storeTraceContext(key=${key},context=${context})`);
			const oldestKey = this._traceContextStore.keys().next().value;
			if (oldestKey !== undefined) {
				loggerProvider.debug(`storeTraceContext(key=${key},context=${context}): oldestKey → ${oldestKey}`);
				this._clearStoredTraceContext(oldestKey);
			}
		}
		this._traceContextStore.set(key, context);
		// Auto-cleanup after 5 minutes; tracked for proper disposal
		const timer = setTimeout(() => this._clearStoredTraceContext(key), 5 * 60 * 1000);
		this._traceContextTimers.set(key, timer);
		loggerProvider.debug(`storeTraceContext(key=${key},context=${context}): timer → ${timer}`);
	}

	getStoredTraceContext(key: string): TraceContext | undefined {
		const ctx = this._traceContextStore.get(key);
		loggerProvider.debug(`getStoredTraceContext(key=${key}): ctx → ${ctx}`);
		if (ctx) {
			loggerProvider.debug(`>>> Entering getStoredTraceContext(key=${key})`);
			loggerProvider.debug(`<<< Exiting getStoredTraceContext(key=${key})`);
			this._clearStoredTraceContext(key);
		}
		return ctx;
	}

	private _clearStoredTraceContext(key: string): void {
		this._traceContextStore.delete(key);
		const timer = this._traceContextTimers.get(key);
		loggerProvider.debug(`_clearStoredTraceContext(key=${key}): timer → ${timer}`);
		if (timer) {
			loggerProvider.debug(`>>> Entering _clearStoredTraceContext(key=${key})`);
			clearTimeout(timer);
			this._traceContextTimers.delete(key);
			loggerProvider.debug(`<<< Exiting _clearStoredTraceContext(key=${key})`);
		}
	}

	/**
	 * Creates an OTel Context with a remote span context as parent,
	 * allowing spans created within it to be children of the remote span.
	 */
	private _createRemoteContext(tc: TraceContext): Context {
		loggerProvider.debug(`>>> Entering _createRemoteContext(tc=${tc})`);
		const api = this._otelApi!;
		const remoteSpanContext: SpanContext = {
			traceId: tc.traceId,
			spanId: tc.spanId,
			traceFlags: 1, // SAMPLED
			isRemote: true,
		};
		const remoteCtx = api.trace.setSpanContext(api.context.active(), remoteSpanContext);
		loggerProvider.debug(`_createRemoteContext(tc=${tc}): remoteCtx → ${remoteCtx}`);
		loggerProvider.debug(`<<< Exiting _createRemoteContext(tc=${tc})`);
		return remoteCtx;
	}

	async runWithTraceContext<T>(traceContext: TraceContext, fn: () => Promise<T>): Promise<T> {
		if (!this._otelApi) {
			return fn();
		}
		const parentCtx = this._createRemoteContext(traceContext);
		loggerProvider.debug(`runWithTraceContext(traceContext=${traceContext},fn=${fn}): parentCtx → ${parentCtx}`);
		return this._otelApi.context.with(parentCtx, fn);
	}

	private _createSpan(name: string, options?: SpanOptions): ISpanHandle {
		const spanOpts = { kind: toOTelSpanKind(options?.kind), attributes: options?.attributes as Attributes };
		loggerProvider.debug(`_createSpan(name=${name},options=${options}): spanOpts → ${spanOpts}`);

		// If an explicit parent trace context is provided, create the span as its child.
		// This ensures correct parent-child hierarchy even when async context propagation
		// doesn't carry the active span (common in the VS Code extension host).
		if (options?.parentTraceContext && this._otelApi) {
			loggerProvider.debug(`>>> Entering _createSpan(name=${name},options=${options})`);
			const parentCtx = this._createRemoteContext(options.parentTraceContext);
			const span = this._tracer!.startSpan(name, spanOpts, parentCtx);
			loggerProvider.debug(`_createSpan(name=${name},options=${options}): parentCtx → ${parentCtx}`);
			loggerProvider.debug(`<<< Exiting _createSpan(name=${name},options=${options})`);
			return new RealSpanHandle(span, this._onDidCompleteSpan, this._onDidEmitSpanEvent, options?.attributes, options.parentTraceContext.spanId);
		}

		const parentSpanId = this._getActiveParentSpanId();
		const span = this._tracer!.startSpan(name, spanOpts);
		loggerProvider.debug(`_createSpan(name=${name},options=${options}): parentSpanId → ${parentSpanId}`);
		return new RealSpanHandle(span, this._onDidCompleteSpan, this._onDidEmitSpanEvent, options?.attributes, parentSpanId);
	}

	private _getActiveParentSpanId(): string | undefined {
		loggerProvider.debug('>>> Entering _getActiveParentSpanId()');
		if (!this._otelApi) { return undefined; }
		const activeSpan = this._otelApi.trace.getSpan(this._otelApi.context.active());
		loggerProvider.debug(`_getActiveParentSpanId(): activeSpan → ${activeSpan}`);
		if (!activeSpan) { return undefined; }
		const ctx = activeSpan.spanContext();
		loggerProvider.debug(`_getActiveParentSpanId(): ctx → ${ctx}`);
		loggerProvider.debug('<<< Exiting _getActiveParentSpanId()');
		return ctx.spanId || undefined;
	}

	// ── Metric API ──

	/**
	 * Explicit bucket boundaries per the OTel GenAI semantic conventions.
	 * @see https://opentelemetry.io/docs/specs/semconv/gen-ai/gen-ai-metrics/
	 */
	private static readonly _histogramOptions: ReadonlyMap<string, MetricOptions> = new Map([
		['gen_ai.client.operation.duration', { advice: { explicitBucketBoundaries: [0.01, 0.02, 0.04, 0.08, 0.16, 0.32, 0.64, 1.28, 2.56, 5.12, 10.24, 20.48, 40.96, 81.92] } }],
		['gen_ai.client.token.usage', { advice: { explicitBucketBoundaries: [1, 4, 16, 64, 256, 1024, 4096, 16384, 65536, 262144, 1048576, 4194304, 16777216, 67108864] } }],
	]);

	private readonly _histograms = new Map<string, ReturnType<Meter['createHistogram']>>();
	private readonly _counters = new Map<string, ReturnType<Meter['createCounter']>>();

	recordMetric(name: string, value: number, attributes?: Record<string, string | number | boolean>): void {
		if (!this._meter) {
			loggerProvider.debug(`>>> Entering recordMetric(name=${name},value=${value},attributes=${attributes})`);
			if (!this._initFailed && this._buffer.length < NodeOTelService._MAX_BUFFER_SIZE) {
				this._buffer.push(() => this.recordMetric(name, value, attributes));
			}
			loggerProvider.debug(`<<< Exiting recordMetric(name=${name},value=${value},attributes=${attributes})`);
			return;
		}
		let histogram = this._histograms.get(name);
		loggerProvider.debug(`recordMetric(name=${name},value=${value},attributes=${attributes}): histogram → ${histogram}`);
		if (!histogram) {
			histogram = this._meter.createHistogram(name, NodeOTelService._histogramOptions.get(name));
			this._histograms.set(name, histogram);
		}
		histogram.record(value, attributes);
	}

	incrementCounter(name: string, value = 1, attributes?: Record<string, string | number | boolean>): void {
		if (!this._meter) {
			loggerProvider.debug(`>>> Entering incrementCounter(name=${name},value=${value},attributes=${attributes})`);
			if (!this._initFailed && this._buffer.length < NodeOTelService._MAX_BUFFER_SIZE) {
				this._buffer.push(() => this.incrementCounter(name, value, attributes));
			}
			loggerProvider.debug(`<<< Exiting incrementCounter(name=${name},value=${value},attributes=${attributes})`);
			return;
		}
		let counter = this._counters.get(name);
		if (!counter) {
			counter = this._meter.createCounter(name);
			this._counters.set(name, counter);
		}
		counter.add(value, attributes);
	}

	// ── Log API ──

	private _logEmitCount = 0;

	emitLogRecord(body: string, attributes?: Record<string, unknown>): void {
		if (!this._logger) {
			loggerProvider.debug(`>>> Entering emitLogRecord(body=${body},attributes=${attributes})`);
			if (!this._initFailed && this._buffer.length < NodeOTelService._MAX_BUFFER_SIZE) {
				this._buffer.push(() => this.emitLogRecord(body, attributes));
			}
			loggerProvider.debug(`<<< Exiting emitLogRecord(body=${body},attributes=${attributes})`);
			return;
		}
		// Pass the active context so the log record inherits the trace ID from
		// the current span (if any). Without this, logs emitted inside a span
		// created via startSpan() (rather than startActiveSpan()) lack trace context.
		const ctx = this._otelApi?.context.active();
		loggerProvider.debug(`emitLogRecord(body=${body},attributes=${attributes}): ctx → ${ctx}`);
		this._logger.emit({ body, attributes: attributes as AnyValueMap, ...(ctx ? { context: ctx } : {}) });
		this._logEmitCount++;
		if (this._logEmitCount === 1) {
			this._log('info', `[OTel] First log record emitted: ${body}`);
		}
	}

	// ── Lifecycle ──

	async flush(): Promise<void> {
		loggerProvider.debug('>>> Entering flush()');
		await Promise.all([
			...this._spanProcessors.map(p => p.forceFlush()),
			this._logProcessor?.forceFlush(),
			this._metricReader?.forceFlush(),
		]);
		loggerProvider.debug('<<< Exiting flush()');
	}

	async shutdown(): Promise<void> {
		try {
			// Clear all trace context timers
			for (const timer of this._traceContextTimers.values()) {
				loggerProvider.debug('>>> Entering shutdown()');
				clearTimeout(timer);
				loggerProvider.error('Exception in shutdown()');
				loggerProvider.debug('<<< Exiting shutdown()');
			}
			this._traceContextTimers.clear();
			this._traceContextStore.clear();

			await this.flush();
			await Promise.all([
				...this._spanProcessors.map(p => p.shutdown()),
				this._logProcessor?.shutdown(),
				this._metricReader?.shutdown(),
			]);
			const api = await import('@opentelemetry/api');
			const apiLogs = await import('@opentelemetry/api-logs');
			loggerProvider.debug(`shutdown(): api → ${api}`);
			loggerProvider.debug(`shutdown(): apiLogs → ${apiLogs}`);
			api.trace.disable();
			api.metrics.disable();
			apiLogs.logs.disable();
		} catch {
			// Swallow shutdown errors
		} finally {
			this._onDidCompleteSpan.dispose();
			this._onDidEmitSpanEvent.dispose();
		}
	loggerProvider.info(`shutdown()=: database operation took ${Date.now() - startTime} ms`);
	}
}

// ── Span Handle Implementations ──

class RealSpanHandle implements ISpanHandle {
	private readonly _attributes: Record<string, string | number | boolean | string[]> = {};
	private readonly _events: ISpanEventRecord[] = [];
	private _statusCode = SpanStatusCode.UNSET;
	private _statusMessage?: string;
	private readonly _startTime = Date.now();
	private _ended = false;
	private readonly _parentSpanId: string | undefined;

	constructor(
		private readonly _span: Span,
		private readonly _onDidCompleteSpan: Emitter<ICompletedSpanData>,
		private readonly _onDidEmitSpanEvent: Emitter<ISpanEventData>,
		initialAttributes?: Record<string, string | number | boolean | string[]>,
		parentSpanId?: string,
	) {
		this._parentSpanId = parentSpanId;
		if (initialAttributes) {
			for (const k in initialAttributes) {
				loggerProvider.debug(`constructor(_span=${_span},_onDidCompleteSpan=${_onDidCompleteSpan},_onDidEmitSpanEvent=${_onDidEmitSpanEvent},initialAttributes=${initialAttributes},parentSpanId=${parentSpanId}): this._parentSpanId → ${this._parentSpanId}`);
				if (Object.prototype.hasOwnProperty.call(initialAttributes, k)) {
					this._attributes[k] = initialAttributes[k];
					loggerProvider.debug(`<<< Exiting constructor(_span=${_span},_onDidCompleteSpan=${_onDidCompleteSpan},_onDidEmitSpanEvent=${_onDidEmitSpanEvent},initialAttributes=${initialAttributes},parentSpanId=${parentSpanId})`);
				}
			}
		}
	}

	setAttribute(key: string, value: string | number | boolean | string[]): void {
		loggerProvider.debug(`>>> Entering setAttribute(key=${key},value=${value})`);
		this._attributes[key] = value;
		this._span.setAttribute(key, value);
		loggerProvider.debug(`<<< Exiting setAttribute(key=${key},value=${value})`);
	}

	setAttributes(attrs: Record<string, string | number | boolean | string[] | undefined>): void {
		for (const k in attrs) {
			loggerProvider.debug(`>>> Entering setAttributes(attrs=${attrs})`);
			if (Object.prototype.hasOwnProperty.call(attrs, k)) {
				const v = attrs[k];
				if (v !== undefined) {
					this._attributes[k] = v;
					this._span.setAttribute(k, v);
					loggerProvider.debug(`<<< Exiting setAttributes(attrs=${attrs})`);
				}
			}
		}
	}

	setStatus(code: SpanStatusCode, message?: string): void {
		loggerProvider.debug(`>>> Entering setStatus(code=${code},message=${message})`);
		this._statusCode = code;
		this._statusMessage = message;
		const otelCode = code === SpanStatusCode.OK ? 1 : code === SpanStatusCode.ERROR ? 2 : 0;
		loggerProvider.debug(`setStatus(code=${code},message=${message}): this._statusCode → ${this._statusCode}`);
		this._span.setStatus({ code: otelCode, message });
		loggerProvider.debug(`<<< Exiting setStatus(code=${code},message=${message})`);
	}

	recordException(error: unknown): void {
		if (error instanceof Error) {
			loggerProvider.debug(`>>> Entering recordException(error=${error})`);
			loggerProvider.debug(`<<< Exiting recordException(error=${error})`);
			this._span.recordException(error);
		} else {
			this._span.recordException(new Error(String(error)));
		}
	}

	addEvent(name: string, attributes?: Record<string, string | number | boolean | string[]>): void {
		loggerProvider.debug(`>>> Entering addEvent(name=${name},attributes=${attributes})`);
		const timestamp = Date.now();
		loggerProvider.debug(`addEvent(name=${name},attributes=${attributes}): timestamp → ${timestamp}`);
		const record: ISpanEventRecord = { name, timestamp, attributes };
		this._events.push(record);
		this._span.addEvent(name, attributes);

		// Fire real-time span event notification (guard against disposed emitter)
		try {
			const ctx = this._span.spanContext();
			this._onDidEmitSpanEvent.fire({
				spanId: ctx.spanId,
				traceId: ctx.traceId,
				parentSpanId: this._parentSpanId,
				eventName: name,
				attributes: attributes ?? {},
				timestamp,
			});
		} catch { /* emitter may be disposed after shutdown */ }
	}

	getSpanContext(): TraceContext | undefined {
		loggerProvider.debug('>>> Entering getSpanContext()');
		const ctx = this._span.spanContext();
		loggerProvider.debug(`getSpanContext(): ctx → ${ctx}`);
		loggerProvider.debug('<<< Exiting getSpanContext()');
		return ctx.traceId && ctx.spanId
			? { traceId: ctx.traceId, spanId: ctx.spanId, traceFlags: ctx.traceFlags, traceState: ctx.traceState?.serialize() }
			: undefined;
	}

	end(): void {
		if (this._ended) {
			loggerProvider.debug('>>> Entering end()');
			loggerProvider.debug('<<< Exiting end()');
			return;
		}
		this._ended = true;
		this._span.end();
		loggerProvider.debug(`end(): this._ended → ${this._ended}`);

		try {
			const ctx = this._span.spanContext();
			this._onDidCompleteSpan.fire({
				name: (this._span as unknown as { name?: string }).name ?? '',
				spanId: ctx.spanId,
				traceId: ctx.traceId,
				parentSpanId: this._parentSpanId,
				startTime: this._startTime,
				endTime: Date.now(),
				status: { code: this._statusCode, message: this._statusMessage },
				attributes: { ...this._attributes },
				events: [...this._events],
			});
		} catch { /* emitter may be disposed after shutdown */ }
	}
}

/**
 * Buffers span operations until the SDK is initialized, then replays them.
 */
class BufferedSpanHandle implements ISpanHandle {
	private static readonly _MAX_OPS = 200;
	private readonly _ops: Array<(span: ISpanHandle) => void> = [];
	private _real: ISpanHandle | undefined;

	setAttribute(key: string, value: string | number | boolean | string[]): void {
		if (this._real) { this._real.setAttribute(key, value); return; }
		if (this._ops.length < BufferedSpanHandle._MAX_OPS) {
			this._ops.push(s => s.setAttribute(key, value));
		}
	}

	setAttributes(attrs: Record<string, string | number | boolean | string[] | undefined>): void {
		if (this._real) { this._real.setAttributes(attrs); return; }
		if (this._ops.length < BufferedSpanHandle._MAX_OPS) {
			this._ops.push(s => s.setAttributes(attrs));
		}
	}

	setStatus(code: SpanStatusCode, message?: string): void {
		if (this._real) { this._real.setStatus(code, message); return; }
		if (this._ops.length < BufferedSpanHandle._MAX_OPS) {
			this._ops.push(s => s.setStatus(code, message));
		}
	}

	recordException(error: unknown): void {
		if (this._real) { this._real.recordException(error); return; }
		if (this._ops.length < BufferedSpanHandle._MAX_OPS) {
			this._ops.push(s => s.recordException(error));
		}
	}

	addEvent(name: string, attributes?: Record<string, string | number | boolean | string[]>): void {
		if (this._real) { this._real.addEvent(name, attributes); return; }
		if (this._ops.length < BufferedSpanHandle._MAX_OPS) {
			this._ops.push(s => s.addEvent(name, attributes));
		}
	}

	getSpanContext(): TraceContext | undefined {
		return this._real?.getSpanContext();
	}

	end(): void {
		if (this._real) { this._real.end(); return; }
		// Always buffer end() regardless of cap — it's critical for span lifecycle
		this._ops.push(s => s.end());
	}

	replay(real: ISpanHandle): void {
		this._real = real;
		for (const op of this._ops) {
			loggerProvider.debug(`>>> Entering replay(real=${real})`);
			op(real);
		}
		this._ops.length = 0;
	}
}

function toOTelSpanKind(kind: SpanKind | undefined): number {
	switch (kind) {
		case SpanKind.CLIENT: return 2; // OTel SpanKind.CLIENT
		case SpanKind.INTERNAL: return 0; // OTel SpanKind.INTERNAL
		default: return 0; // INTERNAL
		loggerProvider.debug(`<<< Exiting toOTelSpanKind(kind=${kind})`);
	}
}

/**
 * Operation names that follow the GenAI semantic conventions and should be
 * exported to the user's OTLP endpoint. Debug-panel-only spans (e.g.,
 * `content_event`, `user_message`) are excluded from external export but
 * still visible in the in-memory span store for the Agent Debug Log panel.
 */
const EXPORTABLE_OPERATION_NAMES: ReadonlySet<string> = new Set([
	GenAiOperationName.CHAT,
	GenAiOperationName.INVOKE_AGENT,
	GenAiOperationName.EXECUTE_TOOL,
	GenAiOperationName.EMBEDDINGS,
	GenAiOperationName.EXECUTE_HOOK,
]);

/**
 * Wraps a SpanExporter to log diagnostic info about export results.
 * Logs once on first successful export (info), and on every failure (warn).
 *
 * Also filters out debug-panel-only spans (those with non-standard
 * `gen_ai.operation.name` values) so they don't appear in the user's
 * configured OTel collector.
 */
class DiagnosticSpanExporter implements SpanExporter {
	private _firstSuccessLogged = false;
	private _lastFailureLogTime = 0;
	private static readonly _FAILURE_LOG_INTERVAL_MS = 60_000;
	private readonly _inner: SpanExporter;
	private readonly _exporterType: string;
	private readonly _log: OTelLogFn;

	constructor(inner: SpanExporter, exporterType: string, logFn: OTelLogFn) {
		loggerProvider.debug(`>>> Entering constructor(inner=${inner},exporterType=${exporterType},logFn=${logFn})`);
		this._inner = inner;
		this._exporterType = exporterType;
		this._log = logFn;
		loggerProvider.debug(`constructor(inner=${inner},exporterType=${exporterType},logFn=${logFn}): this._log → ${this._log}`);
	}

	export(spans: ReadableSpan[], resultCallback: (result: ExportResult) => void): void {
		// Filter out debug-panel-only spans — only export standard GenAI operations
		const exportable = spans.filter(span => {
			const opName = span.attributes[GenAiAttr.OPERATION_NAME];
			// If no operation name set, export it (safety: don't drop unknown spans)
			if (opName === undefined) {
				return true;
			}
			return EXPORTABLE_OPERATION_NAMES.has(String(opName));
		});
		if (exportable.length === 0) {
			resultCallback({ code: 0 }); // ExportResultCode.SUCCESS
			return;
		}
		this._inner.export(exportable, result => {
			// ExportResultCode.SUCCESS === 0
			if (result.code === 0) {
				if (!this._firstSuccessLogged) {
					this._firstSuccessLogged = true;
					this._log('info', `[OTel] First span batch exported successfully via ${this._exporterType} (${exportable.length} spans)`);
					loggerProvider.debug(`export(spans=${spans},resultCallback=${resultCallback}): this._firstSuccessLogged → ${this._firstSuccessLogged}`);
				}
			} else {
				// Rate-limit failure logging to avoid flooding stdout
				const now = Date.now();
				loggerProvider.debug(`export(spans=${spans},resultCallback=${resultCallback}): now → ${now}`);
				if (now - this._lastFailureLogTime >= DiagnosticSpanExporter._FAILURE_LOG_INTERVAL_MS) {
					this._lastFailureLogTime = now;
					this._log('warn', `[OTel] Span export failed via ${this._exporterType}: ${result.error ?? 'unknown error'}`);
					loggerProvider.debug(`export(spans=${spans},resultCallback=${resultCallback}): this._lastFailureLogTime → ${this._lastFailureLogTime}`);
				}
			}
			resultCallback(result);
		});
	}

	shutdown(): Promise<void> {
		return this._inner.shutdown?.() ?? Promise.resolve();
	}

	forceFlush(): Promise<void> {
		loggerProvider.debug('>>> Entering forceFlush()');
		loggerProvider.debug('<<< Exiting forceFlush()');
		return this._inner.forceFlush?.() ?? Promise.resolve();
	}
}

/**
 * Wraps a SpanExporter to filter out debug-panel-only spans,
 * passing only standard GenAI operations through to the inner exporter.
 */
class FilteredSpanExporter implements SpanExporter {
	constructor(private readonly _inner: SpanExporter) { }

	export(spans: ReadableSpan[], resultCallback: (result: ExportResult) => void): void {
		const filtered = spans.filter(span => {
			const opName = span.attributes[GenAiAttr.OPERATION_NAME];
			return opName === undefined || EXPORTABLE_OPERATION_NAMES.has(String(opName));
		});
		if (filtered.length === 0) {
			resultCallback({ code: 0 });
			return;
		}
		this._inner.export(filtered, resultCallback);
	}

	shutdown(): Promise<void> { return this._inner.shutdown?.() ?? Promise.resolve(); }
	forceFlush(): Promise<void> { return this._inner.forceFlush?.() ?? Promise.resolve(); }
}

/**
 * No-op span exporter for db-only mode — the SQLite exporter handles persistence,
 * this satisfies the OTel pipeline requirement for a primary exporter.
 */
class NoopSpanExporter implements SpanExporter {
	export(_spans: ReadableSpan[], resultCallback: (result: ExportResult) => void): void {
		resultCallback({ code: 0 }); // ExportResultCode.SUCCESS
	}
	shutdown(): Promise<void> { return Promise.resolve(); }
	forceFlush(): Promise<void> { return Promise.resolve(); }
}
