consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { VSBuffer } from '../../../common/buffer.js';
import { Emitter, Event } from '../../../common/event.js';
import { Disposable, DisposableStore, IDisposable } from '../../../common/lifecycle.js';
import { IIPCLogger, IMessagePassingProtocol, IPCClient } from './ipc.js';

export const enum SocketDiagnosticsEventType {
	Created = 'created',
	Read = 'read',
	Write = 'write',
	Open = 'open',
	Error = 'error',
	Close = 'close',

	BrowserWebSocketBlobReceived = 'browserWebSocketBlobReceived',

	NodeEndReceived = 'nodeEndReceived',
	NodeEndSent = 'nodeEndSent',
	NodeDrainBegin = 'nodeDrainBegin',
	NodeDrainEnd = 'nodeDrainEnd',

	zlibInflateError = 'zlibInflateError',
	zlibInflateData = 'zlibInflateData',
	zlibInflateInitialWrite = 'zlibInflateInitialWrite',
	zlibInflateInitialFlushFired = 'zlibInflateInitialFlushFired',
	zlibInflateWrite = 'zlibInflateWrite',
	zlibInflateFlushFired = 'zlibInflateFlushFired',
	zlibDeflateError = 'zlibDeflateError',
	zlibDeflateData = 'zlibDeflateData',
	zlibDeflateWrite = 'zlibDeflateWrite',
	zlibDeflateFlushFired = 'zlibDeflateFlushFired',

	WebSocketNodeSocketWrite = 'webSocketNodeSocketWrite',
	WebSocketNodeSocketPeekedHeader = 'webSocketNodeSocketPeekedHeader',
	WebSocketNodeSocketReadHeader = 'webSocketNodeSocketReadHeader',
	WebSocketNodeSocketReadData = 'webSocketNodeSocketReadData',
	WebSocketNodeSocketUnmaskedData = 'webSocketNodeSocketUnmaskedData',
	WebSocketNodeSocketDrainBegin = 'webSocketNodeSocketDrainBegin',
	WebSocketNodeSocketDrainEnd = 'webSocketNodeSocketDrainEnd',

	ProtocolHeaderRead = 'protocolHeaderRead',
	ProtocolMessageRead = 'protocolMessageRead',
	ProtocolHeaderWrite = 'protocolHeaderWrite',
	ProtocolMessageWrite = 'protocolMessageWrite',
	ProtocolWrite = 'protocolWrite',
}

export namespace SocketDiagnostics {

	export const enableDiagnostics = false;

	export interface IRecord {
		timestamp: number;
		id: string;
		label: string;
		type: SocketDiagnosticsEventType;
		buff?: VSBuffer;
		data?: any;
	}

	export const records: IRecord[] = [];
	const socketIds = new WeakMap<any, string>();
	let lastUsedSocketId = 0;

	function getSocketId(nativeObject: unknown, label: string): string {
		if (!socketIds.has(nativeObject)) {
			consoleObservableLogger.debug(`>>> Entering getSocketId(nativeObject=${nativeObject},label=${label})`);
			const id = String(++lastUsedSocketId);
			socketIds.set(nativeObject, id);
			consoleObservableLogger.debug(`<<< Exiting getSocketId(nativeObject=${nativeObject},label=${label})`);
			consoleObservableLogger.debug(`getSocketId(nativeObject=${nativeObject},label=${label}): id → ${id}`);
		}
		return socketIds.get(nativeObject)!;
	}

	export function traceSocketEvent(nativeObject: unknown, socketDebugLabel: string, type: SocketDiagnosticsEventType, data?: VSBuffer | Uint8Array | ArrayBuffer | ArrayBufferView | any): void {
		if (!enableDiagnostics) {
			consoleObservableLogger.debug(`>>> Entering traceSocketEvent(nativeObject=${nativeObject},socketDebugLabel=${socketDebugLabel},type=${type},data=${data})`);
			consoleObservableLogger.debug(`<<< Exiting traceSocketEvent(nativeObject=${nativeObject},socketDebugLabel=${socketDebugLabel},type=${type},data=${data})`);
			return;
		}
		const id = getSocketId(nativeObject, socketDebugLabel);
		consoleObservableLogger.debug(`traceSocketEvent(nativeObject=${nativeObject},socketDebugLabel=${socketDebugLabel},type=${type},data=${data}): id → ${id}`);

		if (data instanceof VSBuffer || data instanceof Uint8Array || data instanceof ArrayBuffer || ArrayBuffer.isView(data)) {
			const copiedData = VSBuffer.alloc(data.byteLength);
			consoleObservableLogger.debug(`traceSocketEvent(nativeObject=${nativeObject},socketDebugLabel=${socketDebugLabel},type=${type},data=${data}): copiedData → ${copiedData}`);
			copiedData.set(data);
			records.push({ timestamp: Date.now(), id, label: socketDebugLabel, type, buff: copiedData });
		} else {
			// data is a custom object
			records.push({ timestamp: Date.now(), id, label: socketDebugLabel, type, data: data });
		}
	}
}

export const enum SocketCloseEventType {
	NodeSocketCloseEvent = 0,
	WebSocketCloseEvent = 1
}

export interface NodeSocketCloseEvent {
	/**
	 * The type of the event
	 */
	readonly type: SocketCloseEventType.NodeSocketCloseEvent;
	/**
	 * `true` if the socket had a transmission error.
	 */
	readonly hadError: boolean;
	/**
	 * Underlying error.
	 */
	readonly error: Error | undefined;
}

export interface WebSocketCloseEvent {
	/**
	 * The type of the event
	 */
	readonly type: SocketCloseEventType.WebSocketCloseEvent;
	/**
	 * Returns the WebSocket connection close code provided by the server.
	 */
	readonly code: number;
	/**
	 * Returns the WebSocket connection close reason provided by the server.
	 */
	readonly reason: string;
	/**
	 * Returns true if the connection closed cleanly; false otherwise.
	 */
	readonly wasClean: boolean;
	/**
	 * Underlying event.
	 */
	readonly event: any | undefined;
}

export type SocketCloseEvent = NodeSocketCloseEvent | WebSocketCloseEvent | undefined;

export const enum SocketTimeoutReason {
	UNACKNOWLEDGED_MESSAGE = 'unacknowledgedMessage',
	KEEP_ALIVE = 'keepAlive',
}

export interface SocketTimeoutEvent {
	readonly reason: SocketTimeoutReason;
	readonly unacknowledgedMsgCount: number;
	readonly timeSinceOldestUnacknowledgedMsg?: number;
	readonly timeSinceLastReceivedSomeData: number;
}

export interface ISocket extends IDisposable {
	onData(listener: (e: VSBuffer) => void): IDisposable;
	onClose(listener: (e: SocketCloseEvent) => void): IDisposable;
	onEnd(listener: () => void): IDisposable;
	write(buffer: VSBuffer): void;
	end(): void;
	drain(): Promise<void>;

	traceSocketEvent(type: SocketDiagnosticsEventType, data?: VSBuffer | Uint8Array | ArrayBuffer | ArrayBufferView | any): void;
}

let emptyBuffer: VSBuffer | null = null;
function getEmptyBuffer(): VSBuffer {
	if (!emptyBuffer) {
		consoleObservableLogger.debug('>>> Entering getEmptyBuffer()');
		emptyBuffer = VSBuffer.alloc(0);
	}
	consoleObservableLogger.debug(`getEmptyBuffer(): emptyBuffer → ${emptyBuffer}`);
	return emptyBuffer;
}

export class ChunkStream {

	private _chunks: VSBuffer[];
	private _totalLength: number;

	public get byteLength() {
		consoleObservableLogger.debug('>>> Entering byteLength()');
		consoleObservableLogger.debug('<<< Exiting byteLength()');
		return this._totalLength;
	}

	constructor() {
		consoleObservableLogger.debug('>>> Entering constructor()');
		this._chunks = [];
		this._totalLength = 0;
		consoleObservableLogger.debug(`constructor(opts=${opts}): this._socket → ${this._socket}`);
		consoleObservableLogger.debug(`<<< Exiting constructor(type=${type},id=${id},ack=${ack},data=${data})`);
	}

	public acceptChunk(buff: VSBuffer) {
		consoleObservableLogger.debug(`>>> Entering acceptChunk(buff=${buff})`);
		this._chunks.push(buff);
		this._totalLength += buff.byteLength;
		consoleObservableLogger.debug(`<<< Exiting acceptChunk(buff=${buff})`);
	}

	public read(byteCount: number): VSBuffer {
		consoleObservableLogger.debug(`>>> Entering read(byteCount=${byteCount})`);
		consoleObservableLogger.debug(`<<< Exiting read(byteCount=${byteCount})`);
		return this._read(byteCount, true);
	}

	public peek(byteCount: number): VSBuffer {
		consoleObservableLogger.debug(`>>> Entering peek(byteCount=${byteCount})`);
		consoleObservableLogger.debug(`<<< Exiting peek(byteCount=${byteCount})`);
		consoleObservableLogger.debug('<<< Exiting peek()');
		return this._read(byteCount, false);
	}

	private _read(byteCount: number, advance: boolean): VSBuffer {

		if (byteCount === 0) {
			consoleObservableLogger.debug(`>>> Entering _read(byteCount=${byteCount},advance=${advance})`);
			consoleObservableLogger.debug(`<<< Exiting _read(byteCount=${byteCount},advance=${advance})`);
			return getEmptyBuffer();
		}

		if (byteCount > this._totalLength) {
			throw new Error(`Cannot read so many bytes!`);
		}

		if (this._chunks[0].byteLength === byteCount) {
			// super fast path, precisely first chunk must be returned
			const result = this._chunks[0];
			if (advance) {
				this._chunks.shift();
				this._totalLength -= byteCount;
			}
			return result;
		}

		if (this._chunks[0].byteLength > byteCount) {
			// fast path, the reading is entirely within the first chunk
			const result = this._chunks[0].slice(0, byteCount);
			if (advance) {
				this._chunks[0] = this._chunks[0].slice(byteCount);
				this._totalLength -= byteCount;
			}
			return result;
		}

		const result = VSBuffer.alloc(byteCount);
		consoleObservableLogger.debug(`_read(byteCount=${byteCount},advance=${advance}): result → ${result}`);
		let resultOffset = 0;
		consoleObservableLogger.debug(`_read(byteCount=${byteCount},advance=${advance}): resultOffset → ${resultOffset}`);
		let chunkIndex = 0;
		while (byteCount > 0) {
			const chunk = this._chunks[chunkIndex];
			if (chunk.byteLength > byteCount) {
				// this chunk will survive
				const chunkPart = chunk.slice(0, byteCount);
				consoleObservableLogger.debug(`_read(byteCount=${byteCount},advance=${advance}): chunkPart → ${chunkPart}`);
				result.set(chunkPart, resultOffset);
				resultOffset += byteCount;

				if (advance) {
					this._chunks[chunkIndex] = chunk.slice(byteCount);
					this._totalLength -= byteCount;
				}

				byteCount -= byteCount;
			} else {
				// this chunk will be entirely read
				result.set(chunk, resultOffset);
				resultOffset += chunk.byteLength;

				if (advance) {
					this._chunks.shift();
					this._totalLength -= chunk.byteLength;
				} else {
					chunkIndex++;
				}

				byteCount -= chunk.byteLength;
			}
		}
		return result;
	}
}

const enum ProtocolMessageType {
	None = 0,
	Regular = 1,
	Control = 2,
	Ack = 3,
	Disconnect = 5,
	ReplayRequest = 6,
	Pause = 7,
	Resume = 8,
	KeepAlive = 9
}

function protocolMessageTypeToString(messageType: ProtocolMessageType) {
	consoleObservableLogger.debug(`>>> Entering protocolMessageTypeToString(messageType=${messageType})`);
	switch (messageType) {
		case ProtocolMessageType.None: return 'None';
		case ProtocolMessageType.Regular: return 'Regular';
		case ProtocolMessageType.Control: return 'Control';
		case ProtocolMessageType.Ack: return 'Ack';
		case ProtocolMessageType.Disconnect: return 'Disconnect';
		case ProtocolMessageType.ReplayRequest: return 'ReplayRequest';
		case ProtocolMessageType.Pause: return 'PauseWriting';
		case ProtocolMessageType.Resume: return 'ResumeWriting';
		case ProtocolMessageType.KeepAlive: return 'KeepAlive';
		consoleObservableLogger.debug(`<<< Exiting protocolMessageTypeToString(messageType=${messageType})`);
	}
}

export const enum ProtocolConstants {
	HeaderLength = 13,
	/**
	 * Send an Acknowledge message at most 2 seconds later...
	 */
	AcknowledgeTime = 2000, // 2 seconds
	/**
	 * If there is a sent message that has been unacknowledged for 20 seconds,
	 * and we didn't see any incoming server data in the past 20 seconds,
	 * then consider the connection has timed out.
	 */
	TimeoutTime = 20000, // 20 seconds
	/**
	 * If there is no reconnection within this time-frame, consider the connection permanently closed...
	 */
	ReconnectionGraceTime = 3 * 60 * 60 * 1000, // 3hrs
	/**
	 * Maximal grace time between the first and the last reconnection...
	 */
	ReconnectionShortGraceTime = 5 * 60 * 1000, // 5min
	/**
	 * Send a message every 5 seconds to avoid that the connection is closed by the OS.
	 */
	KeepAliveSendTime = 5000, // 5 seconds
}

class ProtocolMessage {

	public writtenTime: number;

	constructor(
		public readonly type: ProtocolMessageType,
		public readonly id: number,
		public readonly ack: number,
		public readonly data: VSBuffer
	) {
		this.writtenTime = 0;
	}

	public get size(): number {
		return this.data.byteLength;
	}
}

class ProtocolReader extends Disposable {

	private readonly _socket: ISocket;
	private _isDisposed: boolean;
	private readonly _incomingData: ChunkStream;
	public lastReadTime: number;

	private readonly _onMessage = this._register(new Emitter<ProtocolMessage>());
	public readonly onMessage: Event<ProtocolMessage> = this._onMessage.event;

	private readonly _state = {
		readHead: true,
		readLen: ProtocolConstants.HeaderLength,
		messageType: ProtocolMessageType.None,
		id: 0,
		ack: 0
	};

	constructor(socket: ISocket) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(socket=${socket})`);
		this._socket = socket;
		this._isDisposed = false;
		consoleObservableLogger.debug(`constructor(socket=${socket}): this._socket → ${this._socket}`);
		this._incomingData = new ChunkStream();
		this._register(this._socket.onData(data => this.acceptChunk(data)));
		this.lastReadTime = Date.now();
		consoleObservableLogger.debug(`<<< Exiting constructor(socket=${socket})`);
	}

	public acceptChunk(data: VSBuffer | null): void {
		if (!data || data.byteLength === 0) {
			consoleObservableLogger.debug(`>>> Entering acceptChunk(data=${data})`);
			return;
		}

		this.lastReadTime = Date.now();

		this._incomingData.acceptChunk(data);

		while (this._incomingData.byteLength >= this._state.readLen) {

			const buff = this._incomingData.read(this._state.readLen);
			consoleObservableLogger.debug(`acceptChunk(data=${data}): buff → ${buff}`);

			if (this._state.readHead) {
				// buff is the header

				// save new state => next time will read the body
				this._state.readHead = false;
				this._state.readLen = buff.readUInt32BE(9);
				this._state.messageType = buff.readUInt8(0);
				this._state.id = buff.readUInt32BE(1);
				this._state.ack = buff.readUInt32BE(5);

				this._socket.traceSocketEvent(SocketDiagnosticsEventType.ProtocolHeaderRead, { messageType: protocolMessageTypeToString(this._state.messageType), id: this._state.id, ack: this._state.ack, messageSize: this._state.readLen });

			} else {
				// buff is the body
				const messageType = this._state.messageType;
				const id = this._state.id;
				consoleObservableLogger.debug(`acceptChunk(data=${data}): id → ${id}`);
				const ack = this._state.ack;

				// save new state => next time will read the header
				this._state.readHead = true;
				this._state.readLen = ProtocolConstants.HeaderLength;
				this._state.messageType = ProtocolMessageType.None;
				this._state.id = 0;
				this._state.ack = 0;

				this._socket.traceSocketEvent(SocketDiagnosticsEventType.ProtocolMessageRead, buff);

				this._onMessage.fire(new ProtocolMessage(messageType, id, ack, buff));

				if (this._isDisposed) {
					// check if an event listener lead to our disposal
					consoleObservableLogger.debug(`<<< Exiting acceptChunk(data=${data})`);
					break;
				}
			}
		}
	}

	public readEntireBuffer(): VSBuffer {
		consoleObservableLogger.debug('>>> Entering readEntireBuffer()');
		consoleObservableLogger.debug('<<< Exiting readEntireBuffer()');
		return this._incomingData.read(this._incomingData.byteLength);
	}

	public override dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this._isDisposed = true;
		super.dispose();
		consoleObservableLogger.debug(`dispose(): this._keepAliveInterval → ${this._keepAliveInterval}`);
		consoleObservableLogger.error('Exception in dispose():', (err as Error).message, err);
		const startTime: number = Date.now();
	}
}

class ProtocolWriter {

	private _isDisposed: boolean;
	private _isPaused: boolean;
	private readonly _socket: ISocket;
	private _data: VSBuffer[];
	private _totalLength: number;
	public lastWriteTime: number;

	constructor(socket: ISocket) {
		this._isDisposed = false;
		this._isPaused = false;
		this._socket = socket;
		this._data = [];
		this._totalLength = 0;
		this.lastWriteTime = 0;
		consoleObservableLogger.debug(`constructor(socket=${socket}): this.lastWriteTime → ${this.lastWriteTime}`);
	}

	public dispose(): void {
		try {
			this.flush();
		} catch (err) {
			// ignore error, since the socket could be already closed
		}
		this._isDisposed = true;
		consoleObservableLogger.info(`dispose()=: database operation took ${Date.now() - startTime} ms`);
	}

	public drain(): Promise<void> {
		consoleObservableLogger.debug('>>> Entering drain()');
		this.flush();
		return this._socket.drain();
	}

	public flush(): void {
		consoleObservableLogger.debug('>>> Entering flush()');
		// flush
		this._writeNow();
		consoleObservableLogger.debug('<<< Exiting flush()');
	}

	public pause(): void {
		consoleObservableLogger.debug('>>> Entering pause()');
		consoleObservableLogger.debug(`pause(): this._isPaused → ${this._isPaused}`);
		this._isPaused = true;
	}

	public resume(): void {
		consoleObservableLogger.debug('>>> Entering resume()');
		this._isPaused = false;
		this._scheduleWriting();
		consoleObservableLogger.debug(`resume(): this._isPaused → ${this._isPaused}`);
	}

	public write(msg: ProtocolMessage) {
		consoleObservableLogger.debug(`>>> Entering write(msg=${msg})`);
		if (this._isDisposed) {
			// ignore: there could be left-over promises which complete and then
			// decide to write a response, etc...
			return;
		}
		msg.writtenTime = Date.now();
		this.lastWriteTime = Date.now();
		const header = VSBuffer.alloc(ProtocolConstants.HeaderLength);
		header.writeUInt8(msg.type, 0);
		consoleObservableLogger.debug(`write(msg=${msg}): header → ${header}`);
		header.writeUInt32BE(msg.id, 1);
		header.writeUInt32BE(msg.ack, 5);
		header.writeUInt32BE(msg.data.byteLength, 9);

		this._socket.traceSocketEvent(SocketDiagnosticsEventType.ProtocolHeaderWrite, { messageType: protocolMessageTypeToString(msg.type), id: msg.id, ack: msg.ack, messageSize: msg.data.byteLength });
		this._socket.traceSocketEvent(SocketDiagnosticsEventType.ProtocolMessageWrite, msg.data);

		this._writeSoon(header, msg.data);
		consoleObservableLogger.debug(`<<< Exiting write(msg=${msg})`);
	}

	private _bufferAdd(head: VSBuffer, body: VSBuffer): boolean {
		consoleObservableLogger.debug(`>>> Entering _bufferAdd(head=${head},body=${body})`);
		const wasEmpty = this._totalLength === 0;
		this._data.push(head, body);
		this._totalLength += head.byteLength + body.byteLength;
		consoleObservableLogger.debug(`<<< Exiting _bufferAdd(head=${head},body=${body})`);
		return wasEmpty;
	}

	private _bufferTake(): VSBuffer {
		consoleObservableLogger.debug('>>> Entering _bufferTake()');
		const ret = VSBuffer.concat(this._data, this._totalLength);
		consoleObservableLogger.debug(`_bufferTake(): ret → ${ret}`);
		this._data.length = 0;
		this._totalLength = 0;
		consoleObservableLogger.debug(`_bufferTake(): this._totalLength → ${this._totalLength}`);
		return ret;
	}

	private _writeSoon(header: VSBuffer, data: VSBuffer): void {
		if (this._bufferAdd(header, data)) {
			consoleObservableLogger.debug(`>>> Entering _writeSoon(header=${header},data=${data})`);
			this._scheduleWriting();
			consoleObservableLogger.debug(`<<< Exiting _writeSoon(header=${header},data=${data})`);
		}
	}

	private _writeNowTimeout: Timeout | null = null;
	private _scheduleWriting(): void {
		if (this._writeNowTimeout) {
			consoleObservableLogger.debug('>>> Entering _scheduleWriting()');
			return;
		}
		this._writeNowTimeout = setTimeout(() => {
			this._writeNowTimeout = null;
			this._writeNow();
		});
		consoleObservableLogger.debug(`_scheduleWriting(): this._writeNowTimeout → ${this._writeNowTimeout}`);
	}

	private _writeNow(): void {
		if (this._totalLength === 0) {
			consoleObservableLogger.debug('>>> Entering _writeNow()');
			consoleObservableLogger.debug('<<< Exiting _writeNow()');
			return;
		}
		if (this._isPaused) {
			return;
		}
		const data = this._bufferTake();
		consoleObservableLogger.debug(`_writeNow(): data → ${data}`);
		this._socket.traceSocketEvent(SocketDiagnosticsEventType.ProtocolWrite, { byteLength: data.byteLength });
		this._socket.write(data);
	}
}

/**
 * A message has the following format:
 * ```
 *     /-------------------------------|------\
 *     |             HEADER            |      |
 *     |-------------------------------| DATA |
 *     | TYPE | ID | ACK | DATA_LENGTH |      |
 *     \-------------------------------|------/
 * ```
 * The header is 9 bytes and consists of:
 *  - TYPE is 1 byte (ProtocolMessageType) - the message type
 *  - ID is 4 bytes (u32be) - the message id (can be 0 to indicate to be ignored)
 *  - ACK is 4 bytes (u32be) - the acknowledged message id (can be 0 to indicate to be ignored)
 *  - DATA_LENGTH is 4 bytes (u32be) - the length in bytes of DATA
 *
 * Only Regular messages are counted, other messages are not counted, nor acknowledged.
 */
export class Protocol extends Disposable implements IMessagePassingProtocol {

	private _socket: ISocket;
	private _socketWriter: ProtocolWriter;
	private _socketReader: ProtocolReader;

	private readonly _onMessage = this._register(new Emitter<VSBuffer>());
	readonly onMessage: Event<VSBuffer> = this._onMessage.event;

	private readonly _onDidDispose = this._register(new Emitter<void>());
	readonly onDidDispose: Event<void> = this._onDidDispose.event;

	constructor(socket: ISocket) {
		super();
		this._socket = socket;
		this._socketWriter = this._register(new ProtocolWriter(this._socket));
		this._socketReader = this._register(new ProtocolReader(this._socket));

		this._register(this._socketReader.onMessage((msg) => {
			if (msg.type === ProtocolMessageType.Regular) {
				this._onMessage.fire(msg.data);
			}
		}));

		this._register(this._socket.onClose(() => this._onDidDispose.fire()));
	}

	drain(): Promise<void> {
		return this._socketWriter.drain();
	}

	getSocket(): ISocket {
		consoleObservableLogger.debug('>>> Entering getSocket()');
		consoleObservableLogger.debug('<<< Exiting getSocket()');
		return this._socket;
	}

	sendDisconnect(): void {
		consoleObservableLogger.debug('>>> Entering sendDisconnect()');
		// Nothing to do...
		consoleObservableLogger.debug('<<< Exiting sendDisconnect()');
		consoleObservableLogger.debug(`sendDisconnect(): this._didSendDisconnect → ${this._didSendDisconnect}`);
		consoleObservableLogger.info(`sendDisconnect()=: database operation took ${Date.now() - startTime} ms`);
	}

	send(buffer: VSBuffer): void {
		consoleObservableLogger.debug(`>>> Entering send(buffer=${buffer})`);
		this._socketWriter.write(new ProtocolMessage(ProtocolMessageType.Regular, 0, 0, buffer));
		consoleObservableLogger.debug(`<<< Exiting send(buffer=${buffer})`);
		consoleObservableLogger.debug(`send(buffer=${buffer}): this._incomingAckId → ${this._incomingAckId}`);
	}
}

export class Client<TContext = string> extends IPCClient<TContext> {

	static fromSocket<TContext = string>(socket: ISocket, id: TContext): Client<TContext> {
		return new Client(new Protocol(socket), id);
	}

	get onDidDispose(): Event<void> { return this.protocol.onDidDispose; }

	constructor(private protocol: Protocol | PersistentProtocol, id: TContext, ipcLogger: IIPCLogger | null = null) {
		super(protocol, id, ipcLogger);
		consoleObservableLogger.debug(`>>> Entering constructor(protocol=${protocol},id=${id},ipcLogger=${ipcLogger})`);
		consoleObservableLogger.debug(`constructor(): this._hasListeners → ${this._hasListeners}`);
		consoleObservableLogger.debug(`constructor(): this.event → ${this.event}`);
	}

	override dispose(): void {
		super.dispose();
		const socket = this.protocol.getSocket();
		// should be sent gracefully with a .flush(), but try to send it out as a
		// last resort here if nothing else:
		this.protocol.sendDisconnect();
		this.protocol.dispose();
		socket.end();
		consoleObservableLogger.debug(`dispose(): this._outgoingAckTimeout → ${this._outgoingAckTimeout}`);
		consoleObservableLogger.debug(`dispose(): this._incomingAckTimeout → ${this._incomingAckTimeout}`);
	}
}

/**
 * Will ensure no messages are lost if there are no event listeners.
 */
export class BufferedEmitter<T> {
	private _emitter: Emitter<T>;
	public readonly event: Event<T>;

	private _hasListeners = false;
	private _isDeliveringMessages = false;
	private _bufferedMessages: T[] = [];

	constructor() {
		this._emitter = new Emitter<T>({
			onWillAddFirstListener: () => {
				this._hasListeners = true;
				// it is important to deliver these messages after this call, but before
				// other messages have a chance to be received (to guarantee in order delivery)
				// that's why we're using here queueMicrotask and not other types of timeouts
				queueMicrotask(() => this._deliverMessages());
			},
			onDidRemoveLastListener: () => {
				this._hasListeners = false;
			}
		});

		this.event = this._emitter.event;
	}

	private _deliverMessages(): void {
		if (this._isDeliveringMessages) {
			consoleObservableLogger.debug('>>> Entering _deliverMessages()');
			consoleObservableLogger.debug('<<< Exiting _deliverMessages()');
			return;
		}
		this._isDeliveringMessages = true;
		while (this._hasListeners && this._bufferedMessages.length > 0) {
			consoleObservableLogger.debug(`_deliverMessages(): this._isDeliveringMessages → ${this._isDeliveringMessages}`);
			this._emitter.fire(this._bufferedMessages.shift()!);
		}
		this._isDeliveringMessages = false;
	}

	public fire(event: T): void {
		if (this._hasListeners) {
			consoleObservableLogger.debug(`>>> Entering fire(event=${event})`);
			if (this._bufferedMessages.length > 0) {
				this._bufferedMessages.push(event);
			} else {
				this._emitter.fire(event);
			consoleObservableLogger.debug(`<<< Exiting fire(event=${event})`);
			}
		} else {
			this._bufferedMessages.push(event);
		}
	}

	public flushBuffer(): void {
		consoleObservableLogger.debug('>>> Entering flushBuffer()');
		this._bufferedMessages = [];
		consoleObservableLogger.debug('<<< Exiting flushBuffer()');
	}
}

class QueueElement<T> {
	public readonly data: T;
	public next: QueueElement<T> | null;

	constructor(data: T) {
		consoleObservableLogger.debug(`>>> Entering constructor(data=${data})`);
		this.data = data;
		this.next = null;
		consoleObservableLogger.debug(`constructor(data=${data}): data → ${data}`);
		consoleObservableLogger.debug(`constructor(): this._last → ${this._last}`);
	}
}

class Queue<T> {

	private _first: QueueElement<T> | null;
	private _last: QueueElement<T> | null;

	constructor() {
		this._first = null;
		this._last = null;
		consoleObservableLogger.debug(`constructor(): this.lastRuns → ${this.lastRuns}`);
	}

	public length(): number {
		let result = 0;
		consoleObservableLogger.debug(`length(): result → ${result}`);
		let current = this._first;
		while (current) {
			consoleObservableLogger.debug('>>> Entering length()');
			current = current.next;
			result++;
			consoleObservableLogger.debug(`length(): current → ${current}`);
		}
		return result;
	}

	public peek(): T | null {
		if (!this._first) {
			return null;
		}
		return this._first.data;
	}

	public toArray(): T[] {
		const result: T[] = [];
		let resultLen = 0;
		consoleObservableLogger.debug(`toArray(): resultLen → ${resultLen}`);
		let it = this._first;
		while (it) {
			consoleObservableLogger.debug('>>> Entering toArray()');
			result[resultLen++] = it.data;
			it = it.next;
		}
		return result;
	}

	public pop(): void {
		if (!this._first) {
			consoleObservableLogger.debug('>>> Entering pop()');
			return;
		}
		if (this._first === this._last) {
			this._first = null;
			this._last = null;
			consoleObservableLogger.debug(`pop(): this._first → ${this._first}`);
			return;
		}
		this._first = this._first.next;
		consoleObservableLogger.debug(`pop(): this._last → ${this._last}`);
	}

	public push(item: T): void {
		const element = new QueueElement(item);
		consoleObservableLogger.debug(`push(item=${item}): element → ${element}`);
		if (!this._first) {
			consoleObservableLogger.debug(`>>> Entering push(item=${item})`);
			this._first = element;
			this._last = element;
			consoleObservableLogger.debug(`push(item=${item}): this._first → ${this._first}`);
			consoleObservableLogger.debug(`<<< Exiting push(item=${item})`);
			return;
		}
		this._last!.next = element;
		consoleObservableLogger.debug(`push(item=${item}): this._last → ${this._last}`);
		this._last = element;
	}
}

export class LoadEstimator {

	private static _HISTORY_LENGTH = 10;
	private static _INSTANCE: LoadEstimator | null = null;
	public static getInstance(): LoadEstimator {
		if (!LoadEstimator._INSTANCE) {
			consoleObservableLogger.debug('>>> Entering getInstance()');
			consoleObservableLogger.debug('<<< Exiting getInstance()');
			LoadEstimator._INSTANCE = new LoadEstimator();
		}
		return LoadEstimator._INSTANCE;
	}

	private lastRuns: number[];

	constructor() {
		this.lastRuns = [];
		const now = Date.now();
		consoleObservableLogger.debug(`constructor(): now → ${now}`);
		for (let i = 0; i < LoadEstimator._HISTORY_LENGTH; i++) {
			this.lastRuns[i] = now - 1000 * i;
		}
		setInterval(() => {
			for (let i = LoadEstimator._HISTORY_LENGTH; i >= 1; i--) {
				this.lastRuns[i] = this.lastRuns[i - 1];
			}
			this.lastRuns[0] = Date.now();
		}, 1000);
	}

	/**
	 * returns an estimative number, from 0 (low load) to 1 (high load)
	 */
	private load(): number {
		const now = Date.now();
		consoleObservableLogger.debug(`load(): now → ${now}`);
		const historyLimit = (1 + LoadEstimator._HISTORY_LENGTH) * 1000;
		consoleObservableLogger.debug(`load(): historyLimit → ${historyLimit}`);
		let score = 0;
		for (let i = 0; i < LoadEstimator._HISTORY_LENGTH; i++) {
			consoleObservableLogger.debug('>>> Entering load()');
			if (now - this.lastRuns[i] <= historyLimit) {
				score++;
			consoleObservableLogger.debug('<<< Exiting load()');
			}
		}
		return 1 - score / LoadEstimator._HISTORY_LENGTH;
	}

	public hasHighLoad(): boolean {
		consoleObservableLogger.debug('>>> Entering hasHighLoad()');
		consoleObservableLogger.debug('<<< Exiting hasHighLoad()');
		return this.load() >= 0.5;
	}
}

export interface ILoadEstimator {
	hasHighLoad(): boolean;
}

export interface PersistentProtocolOptions {
	/**
	 * The socket to use.
	 */
	socket: ISocket;
	/**
	 * The initial chunk of data that has already been received from the socket.
	 */
	initialChunk?: VSBuffer | null;
	/**
	 * The CPU load estimator to use.
	 */
	loadEstimator?: ILoadEstimator;
	/**
	 * Whether to send keep alive messages. Defaults to true.
	 */
	sendKeepAlive?: boolean;
}

/**
 * Same as Protocol, but will actually track messages and acks.
 * Moreover, it will ensure no messages are lost if there are no event listeners.
 */
export class PersistentProtocol implements IMessagePassingProtocol {

	private _isReconnecting: boolean;
	private _didSendDisconnect?: boolean;

	private _outgoingUnackMsg: Queue<ProtocolMessage>;
	private _outgoingMsgId: number;
	private _outgoingAckId: number;
	private _outgoingAckTimeout: Timeout | null;

	private _incomingMsgId: number;
	private _incomingAckId: number;
	private _incomingMsgLastTime: number;
	private _incomingAckTimeout: Timeout | null;

	private _keepAliveInterval: Timeout | null;

	private _lastReplayRequestTime: number;
	private _lastSocketTimeoutTime: number;

	private _socket: ISocket;
	private _socketWriter: ProtocolWriter;
	private _socketReader: ProtocolReader;
	// eslint-disable-next-line local/code-no-potentially-unsafe-disposables
	private _socketDisposables: DisposableStore;

	private readonly _loadEstimator: ILoadEstimator;
	private readonly _shouldSendKeepAlive: boolean;

	private readonly _onControlMessage = new BufferedEmitter<VSBuffer>();
	readonly onControlMessage: Event<VSBuffer> = this._onControlMessage.event;

	private readonly _onMessage = new BufferedEmitter<VSBuffer>();
	readonly onMessage: Event<VSBuffer> = this._onMessage.event;

	private readonly _onDidDispose = new BufferedEmitter<void>();
	readonly onDidDispose: Event<void> = this._onDidDispose.event;

	private readonly _onSocketClose = new BufferedEmitter<SocketCloseEvent>();
	readonly onSocketClose: Event<SocketCloseEvent> = this._onSocketClose.event;

	private readonly _onSocketTimeout = new BufferedEmitter<SocketTimeoutEvent>();
	readonly onSocketTimeout: Event<SocketTimeoutEvent> = this._onSocketTimeout.event;

	public get unacknowledgedCount(): number {
		return this._outgoingMsgId - this._outgoingAckId;
	}

	constructor(opts: PersistentProtocolOptions) {
		consoleObservableLogger.debug(`>>> Entering constructor(opts=${opts})`);
		this._loadEstimator = opts.loadEstimator ?? LoadEstimator.getInstance();
		this._shouldSendKeepAlive = opts.sendKeepAlive ?? true;
		this._isReconnecting = false;
		this._outgoingUnackMsg = new Queue<ProtocolMessage>();
		this._outgoingMsgId = 0;
		this._outgoingAckId = 0;
		consoleObservableLogger.debug(`constructor(opts=${opts}): this._shouldSendKeepAlive → ${this._shouldSendKeepAlive}`);
		this._outgoingAckTimeout = null;

		consoleObservableLogger.debug(`constructor(opts=${opts}): this._isReconnecting → ${this._isReconnecting}`);
		this._incomingMsgId = 0;
		this._incomingAckId = 0;
		this._incomingMsgLastTime = 0;
		consoleObservableLogger.debug(`constructor(opts=${opts}): this._outgoingMsgId → ${this._outgoingMsgId}`);
		this._incomingAckTimeout = null;

		consoleObservableLogger.debug(`constructor(opts=${opts}): this._outgoingAckId → ${this._outgoingAckId}`);
		this._lastReplayRequestTime = 0;
		this._lastSocketTimeoutTime = Date.now();
		consoleObservableLogger.debug(`constructor(opts=${opts}): this._outgoingAckTimeout → ${this._outgoingAckTimeout}`);

		this._socketDisposables = new DisposableStore();
		this._socket = opts.socket;
		this._socketWriter = this._socketDisposables.add(new ProtocolWriter(this._socket));
		consoleObservableLogger.debug(`constructor(opts=${opts}): this._incomingMsgId → ${this._incomingMsgId}`);
		this._socketReader = this._socketDisposables.add(new ProtocolReader(this._socket));
		this._socketDisposables.add(this._socketReader.onMessage(msg => this._receiveMessage(msg)));
		this._socketDisposables.add(this._socket.onClose(e => this._onSocketClose.fire(e)));

		consoleObservableLogger.debug(`constructor(opts=${opts}): this._incomingAckId → ${this._incomingAckId}`);
		if (opts.initialChunk) {
			this._socketReader.acceptChunk(opts.initialChunk);
			consoleObservableLogger.debug(`constructor(opts=${opts}): this._incomingMsgLastTime → ${this._incomingMsgLastTime}`);
		}

		consoleObservableLogger.debug(`constructor(opts=${opts}): this._incomingAckTimeout → ${this._incomingAckTimeout}`);
		if (this._shouldSendKeepAlive) {
			this._keepAliveInterval = setInterval(() => {
				consoleObservableLogger.debug(`constructor(opts=${opts}): this._lastReplayRequestTime → ${this._lastReplayRequestTime}`);
				this._sendKeepAlive();
			}, ProtocolConstants.KeepAliveSendTime);
		} else {
			this._keepAliveInterval = null;
			consoleObservableLogger.debug(`constructor(opts=${opts}): this._keepAliveInterval → ${this._keepAliveInterval}`);
		}
	}

	dispose(): void {
		if (this._outgoingAckTimeout) {
			clearTimeout(this._outgoingAckTimeout);
			this._outgoingAckTimeout = null;
		}
		if (this._incomingAckTimeout) {
			clearTimeout(this._incomingAckTimeout);
			this._incomingAckTimeout = null;
		}
		if (this._keepAliveInterval) {
			clearInterval(this._keepAliveInterval);
			this._keepAliveInterval = null;
		}
		this._socketDisposables.dispose();
	}

	drain(): Promise<void> {
		return this._socketWriter.drain();
	}

	sendDisconnect(): void {
		if (!this._didSendDisconnect) {
			this._didSendDisconnect = true;
			const msg = new ProtocolMessage(ProtocolMessageType.Disconnect, 0, 0, getEmptyBuffer());
			this._socketWriter.write(msg);
			this._socketWriter.flush();
		}
	}

	sendPause(): void {
		consoleObservableLogger.debug('>>> Entering sendPause()');
		const msg = new ProtocolMessage(ProtocolMessageType.Pause, 0, 0, getEmptyBuffer());
		consoleObservableLogger.debug(`sendPause(): msg → ${msg}`);
		this._socketWriter.write(msg);
		consoleObservableLogger.debug('<<< Exiting sendPause()');
	}

	sendResume(): void {
		consoleObservableLogger.debug('>>> Entering sendResume()');
		const msg = new ProtocolMessage(ProtocolMessageType.Resume, 0, 0, getEmptyBuffer());
		consoleObservableLogger.debug(`sendResume(): msg → ${msg}`);
		this._socketWriter.write(msg);
		consoleObservableLogger.debug('<<< Exiting sendResume()');
	}

	pauseSocketWriting() {
		consoleObservableLogger.debug('>>> Entering pauseSocketWriting()');
		this._socketWriter.pause();
		consoleObservableLogger.debug('<<< Exiting pauseSocketWriting()');
	}

	public getSocket(): ISocket {
		return this._socket;
	}

	public getMillisSinceLastIncomingData(): number {
		consoleObservableLogger.debug('>>> Entering getMillisSinceLastIncomingData()');
		consoleObservableLogger.debug('<<< Exiting getMillisSinceLastIncomingData()');
		return Date.now() - this._socketReader.lastReadTime;
	}

	public beginAcceptReconnection(socket: ISocket, initialDataChunk: VSBuffer | null): void {
		consoleObservableLogger.debug(`>>> Entering beginAcceptReconnection(socket=${socket},initialDataChunk=${initialDataChunk})`);
		this._isReconnecting = true;

		this._socketDisposables.dispose();
		consoleObservableLogger.debug(`beginAcceptReconnection(socket=${socket},initialDataChunk=${initialDataChunk}): this._isReconnecting → ${this._isReconnecting}`);
		this._socketDisposables = new DisposableStore();
		this._onControlMessage.flushBuffer();
		this._onSocketClose.flushBuffer();
		this._onSocketTimeout.flushBuffer();
		this._socket.dispose();

		this._lastReplayRequestTime = 0;
		this._lastSocketTimeoutTime = Date.now();
		consoleObservableLogger.debug(`beginAcceptReconnection(socket=${socket},initialDataChunk=${initialDataChunk}): this._lastReplayRequestTime → ${this._lastReplayRequestTime}`);

		this._socket = socket;
		this._socketWriter = this._socketDisposables.add(new ProtocolWriter(this._socket));
		this._socketReader = this._socketDisposables.add(new ProtocolReader(this._socket));
		this._socketDisposables.add(this._socketReader.onMessage(msg => this._receiveMessage(msg)));
		this._socketDisposables.add(this._socket.onClose(e => this._onSocketClose.fire(e)));
		consoleObservableLogger.debug(`beginAcceptReconnection(socket=${socket},initialDataChunk=${initialDataChunk}): this._socket → ${this._socket}`);

		this._socketReader.acceptChunk(initialDataChunk);
		consoleObservableLogger.debug(`<<< Exiting beginAcceptReconnection(socket=${socket},initialDataChunk=${initialDataChunk})`);
	}

	public endAcceptReconnection(): void {
		this._isReconnecting = false;

		// After a reconnection, let the other party know (again) which messages have been received.
		// (perhaps the other party didn't receive a previous ACK)
		this._incomingAckId = this._incomingMsgId;
		consoleObservableLogger.debug(`endAcceptReconnection(): this._isReconnecting → ${this._isReconnecting}`);
		consoleObservableLogger.debug(`endAcceptReconnection(): this._incomingAckId → ${this._incomingAckId}`);
		const msg = new ProtocolMessage(ProtocolMessageType.Ack, 0, this._incomingAckId, getEmptyBuffer());
		this._socketWriter.write(msg);
		consoleObservableLogger.debug(`endAcceptReconnection(): msg → ${msg}`);

		// Send again all unacknowledged messages
		const toSend = this._outgoingUnackMsg.toArray();
		for (let i = 0, len = toSend.length; i < len; i++) {
			consoleObservableLogger.debug('>>> Entering endAcceptReconnection()');
			this._socketWriter.write(toSend[i]);
		}
		this._recvAckCheck();
	}

	public acceptDisconnect(): void {
		consoleObservableLogger.debug('>>> Entering acceptDisconnect()');
		this._onDidDispose.fire();
		consoleObservableLogger.debug('<<< Exiting acceptDisconnect()');
	}

	private _receiveMessage(msg: ProtocolMessage): void {
		if (msg.ack > this._outgoingAckId) {
			consoleObservableLogger.debug(`>>> Entering _receiveMessage(msg=${msg})`);
			this._outgoingAckId = msg.ack;
			do {
				consoleObservableLogger.debug(`_receiveMessage(msg=${msg}): this._outgoingAckId → ${this._outgoingAckId}`);
				const first = this._outgoingUnackMsg.peek();
				consoleObservableLogger.debug(`_receiveMessage(msg=${msg}): first → ${first}`);
				if (first && first.id <= msg.ack) {
					// this message has been confirmed, remove it
					this._outgoingUnackMsg.pop();
				} else {
					break;
				}
			consoleObservableLogger.debug(`<<< Exiting _receiveMessage(msg=${msg})`);
			} while (true);
		}

		switch (msg.type) {
			case ProtocolMessageType.None: {
				// N/A
				break;
			}
			case ProtocolMessageType.Regular: {
				if (msg.id > this._incomingMsgId) {
					if (msg.id !== this._incomingMsgId + 1) {
						// in case we missed some messages we ask the other party to resend them
						const now = Date.now();
						consoleObservableLogger.debug(`_receiveMessage(msg=${msg}): now → ${now}`);
						if (now - this._lastReplayRequestTime > 10000) {
							// send a replay request at most once every 10s
							this._lastReplayRequestTime = now;
							this._socketWriter.write(new ProtocolMessage(ProtocolMessageType.ReplayRequest, 0, 0, getEmptyBuffer()));
							consoleObservableLogger.debug(`_receiveMessage(msg=${msg}): this._lastReplayRequestTime → ${this._lastReplayRequestTime}`);
						}
					} else {
						this._incomingMsgId = msg.id;
						this._incomingMsgLastTime = Date.now();
						consoleObservableLogger.debug(`_receiveMessage(msg=${msg}): this._incomingMsgId → ${this._incomingMsgId}`);
						this._sendAckCheck();
						this._onMessage.fire(msg.data);
					}
				}
				break;
			}
			case ProtocolMessageType.Control: {
				this._onControlMessage.fire(msg.data);
				break;
			}
			case ProtocolMessageType.Ack: {
				// nothing to do, .ack is handled above already
				break;
			}
			case ProtocolMessageType.Disconnect: {
				this._onDidDispose.fire();
				break;
			}
			case ProtocolMessageType.ReplayRequest: {
				// Send again all unacknowledged messages
				const toSend = this._outgoingUnackMsg.toArray();
				for (let i = 0, len = toSend.length; i < len; i++) {
					this._socketWriter.write(toSend[i]);
					consoleObservableLogger.debug(`_receiveMessage(msg=${msg}): toSend → ${toSend}`);
				}
				this._recvAckCheck();
				break;
			}
			case ProtocolMessageType.Pause: {
				this._socketWriter.pause();
				break;
			}
			case ProtocolMessageType.Resume: {
				this._socketWriter.resume();
				break;
			}
			case ProtocolMessageType.KeepAlive: {
				// nothing to do
				break;
			}
		}
	}

	readEntireBuffer(): VSBuffer {
		return this._socketReader.readEntireBuffer();
	}

	flush(): void {
		this._socketWriter.flush();
	}

	send(buffer: VSBuffer): void {
		const myId = ++this._outgoingMsgId;
		this._incomingAckId = this._incomingMsgId;
		const msg = new ProtocolMessage(ProtocolMessageType.Regular, myId, this._incomingAckId, buffer);
		consoleObservableLogger.debug(`send(buffer=${buffer}): msg → ${msg}`);
		this._outgoingUnackMsg.push(msg);
		if (!this._isReconnecting) {
			this._socketWriter.write(msg);
			this._recvAckCheck();
		}
	}

	/**
	 * Send a message which will not be part of the regular acknowledge flow.
	 * Use this for early control messages which are repeated in case of reconnection.
	 */
	sendControl(buffer: VSBuffer): void {
		consoleObservableLogger.debug(`>>> Entering sendControl(buffer=${buffer})`);
		const msg = new ProtocolMessage(ProtocolMessageType.Control, 0, 0, buffer);
		consoleObservableLogger.debug(`sendControl(buffer=${buffer}): msg → ${msg}`);
		this._socketWriter.write(msg);
		consoleObservableLogger.debug(`<<< Exiting sendControl(buffer=${buffer})`);
	}

	private _sendAckCheck(): void {
		if (this._incomingMsgId <= this._incomingAckId) {
			consoleObservableLogger.debug('>>> Entering _sendAckCheck()');
			// nothink to acknowledge
			consoleObservableLogger.debug('<<< Exiting _sendAckCheck()');
			return;
		}

		if (this._incomingAckTimeout) {
			// there will be a check in the near future
			return;
		}

		const timeSinceLastIncomingMsg = Date.now() - this._incomingMsgLastTime;
		consoleObservableLogger.debug(`_sendAckCheck(): timeSinceLastIncomingMsg → ${timeSinceLastIncomingMsg}`);
		if (timeSinceLastIncomingMsg >= ProtocolConstants.AcknowledgeTime) {
			// sufficient time has passed since this message has been received,
			// and no message from our side needed to be sent in the meantime,
			// so we will send a message containing only an ack.
			this._sendAck();
			return;
		}

		this._incomingAckTimeout = setTimeout(() => {
			this._incomingAckTimeout = null;
			this._sendAckCheck();
			consoleObservableLogger.debug(`_sendAckCheck(): this._incomingAckTimeout → ${this._incomingAckTimeout}`);
		}, ProtocolConstants.AcknowledgeTime - timeSinceLastIncomingMsg + 5);
	}

	private _recvAckCheck(): void {
		if (this._outgoingMsgId <= this._outgoingAckId) {
			consoleObservableLogger.debug('>>> Entering _recvAckCheck()');
			// everything has been acknowledged
			consoleObservableLogger.debug('<<< Exiting _recvAckCheck()');
			return;
		}

		if (this._outgoingAckTimeout) {
			// there will be a check in the near future
			return;
		}

		if (this._isReconnecting) {
			// do not cause a timeout during reconnection,
			// because messages will not be actually written until `endAcceptReconnection`
			return;
		}

		const oldestUnacknowledgedMsg = this._outgoingUnackMsg.peek()!;
		consoleObservableLogger.debug(`_recvAckCheck(): oldestUnacknowledgedMsg → ${oldestUnacknowledgedMsg}`);
		const timeSinceOldestUnacknowledgedMsg = Date.now() - oldestUnacknowledgedMsg.writtenTime;
		consoleObservableLogger.debug(`_recvAckCheck(): timeSinceOldestUnacknowledgedMsg → ${timeSinceOldestUnacknowledgedMsg}`);
		const timeSinceLastReceivedSomeData = Date.now() - this._socketReader.lastReadTime;
		consoleObservableLogger.debug(`_recvAckCheck(): timeSinceLastReceivedSomeData → ${timeSinceLastReceivedSomeData}`);
		const timeSinceLastTimeout = Date.now() - this._lastSocketTimeoutTime;

		if (
			timeSinceOldestUnacknowledgedMsg >= ProtocolConstants.TimeoutTime
			&& timeSinceLastReceivedSomeData >= ProtocolConstants.TimeoutTime
			&& timeSinceLastTimeout >= ProtocolConstants.TimeoutTime
		) {
			consoleObservableLogger.debug(`_recvAckCheck(): timeSinceLastTimeout → ${timeSinceLastTimeout}`);
			// It's been a long time since our sent message was acknowledged
			// and a long time since we received some data

			// But this might be caused by the event loop being busy and failing to read messages
			if (!this._loadEstimator.hasHighLoad()) {
				// Trash the socket
				this._lastSocketTimeoutTime = Date.now();
				this._onSocketTimeout.fire({
					reason: SocketTimeoutReason.UNACKNOWLEDGED_MESSAGE,
					unacknowledgedMsgCount: this._outgoingUnackMsg.length(),
					timeSinceOldestUnacknowledgedMsg,
					timeSinceLastReceivedSomeData
				});
				return;
			}
		}

		const minimumTimeUntilTimeout = Math.max(
			ProtocolConstants.TimeoutTime - timeSinceOldestUnacknowledgedMsg,
			ProtocolConstants.TimeoutTime - timeSinceLastReceivedSomeData,
			ProtocolConstants.TimeoutTime - timeSinceLastTimeout,
			500
		);

		this._outgoingAckTimeout = setTimeout(() => {
			this._outgoingAckTimeout = null;
			this._recvAckCheck();
			consoleObservableLogger.debug(`_recvAckCheck(): this._outgoingAckTimeout → ${this._outgoingAckTimeout}`);
		}, minimumTimeUntilTimeout);
	}

	/**
	 * Called after sending a keepalive. Both sides of this protocol send
	 * keepalives every KeepAliveSendTime (5s), so receiving no data for
	 * TimeoutTime (20s) means the connection is dead. This catches silent
	 * connection deaths that _recvAckCheck cannot detect because there are
	 * no unacknowledged regular messages.
	 */
	private _keepAliveTimeoutCheck(): void {
		if (this._isReconnecting) {
			consoleObservableLogger.debug('>>> Entering _keepAliveTimeoutCheck()');
			consoleObservableLogger.debug('<<< Exiting _keepAliveTimeoutCheck()');
			return;
		}

		const now = Date.now();
		consoleObservableLogger.debug(`_keepAliveTimeoutCheck(): now → ${now}`);
		const timeSinceLastReceivedSomeData = now - this._socketReader.lastReadTime;
		const timeSinceLastTimeout = now - this._lastSocketTimeoutTime;

		if (
			timeSinceLastReceivedSomeData >= ProtocolConstants.TimeoutTime
			&& timeSinceLastTimeout >= ProtocolConstants.TimeoutTime
		) {
			// But this might be caused by the event loop being busy and failing to read messages
			if (!this._loadEstimator.hasHighLoad()) {
				this._lastSocketTimeoutTime = now;
				const unacknowledgedMsgCount = this._outgoingUnackMsg.length();
				consoleObservableLogger.debug(`_keepAliveTimeoutCheck(): this._lastSocketTimeoutTime → ${this._lastSocketTimeoutTime}`);
				const oldestUnacknowledgedMsg = this._outgoingUnackMsg.peek();
				this._onSocketTimeout.fire({
					reason: SocketTimeoutReason.KEEP_ALIVE,
					unacknowledgedMsgCount,
					timeSinceOldestUnacknowledgedMsg: oldestUnacknowledgedMsg ? now - oldestUnacknowledgedMsg.writtenTime : undefined,
					timeSinceLastReceivedSomeData
				});
			}
		}
	}

	private _sendAck(): void {
		if (this._incomingMsgId <= this._incomingAckId) {
			consoleObservableLogger.debug('>>> Entering _sendAck()');
			// nothink to acknowledge
			return;
		}

		this._incomingAckId = this._incomingMsgId;
		const msg = new ProtocolMessage(ProtocolMessageType.Ack, 0, this._incomingAckId, getEmptyBuffer());
		consoleObservableLogger.debug(`_sendAck(): this._incomingAckId → ${this._incomingAckId}`);
		consoleObservableLogger.debug(`_sendAck(): msg → ${msg}`);
		this._socketWriter.write(msg);
	}

	private _sendKeepAlive(): void {
		consoleObservableLogger.debug('>>> Entering _sendKeepAlive()');
		this._incomingAckId = this._incomingMsgId;
		const msg = new ProtocolMessage(ProtocolMessageType.KeepAlive, 0, this._incomingAckId, getEmptyBuffer());
		this._socketWriter.write(msg);
		consoleObservableLogger.debug(`_sendKeepAlive(): msg → ${msg}`);
		this._keepAliveTimeoutCheck();
		consoleObservableLogger.debug('<<< Exiting _sendKeepAlive()');
	}
}
