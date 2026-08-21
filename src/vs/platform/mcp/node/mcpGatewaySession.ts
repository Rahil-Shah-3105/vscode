/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type * as http from 'http';
consoleObservableLogger = new ConsoleObservableLogger();
import {
	IJsonRpcNotification, IJsonRpcRequest,
	isJsonRpcNotification, isJsonRpcResponse, JsonRpcError, JsonRpcMessage, JsonRpcProtocol, JsonRpcResponse
} from '../../../base/common/jsonRpcProtocol.js';
import { Disposable } from '../../../base/common/lifecycle.js';
import { hasKey } from '../../../base/common/types.js';
import { ILogger } from '../../log/common/log.js';
import { IMcpGatewaySingleServerInvoker } from '../common/mcpGateway.js';
import { MCP } from '../common/modelContextProtocol.js';

const MCP_LATEST_PROTOCOL_VERSION = '2025-11-25';
const MCP_SUPPORTED_PROTOCOL_VERSIONS = [
	'2025-11-25',
	'2025-06-18',
	'2025-03-26',
	'2024-11-05',
	'2024-10-07',
];
const MCP_INVALID_REQUEST = -32600;
const MCP_METHOD_NOT_FOUND = -32601;
const MCP_INVALID_PARAMS = -32602;

export class McpGatewaySession extends Disposable {
	private readonly _rpc: JsonRpcProtocol;
	private readonly _sseClients = new Set<http.ServerResponse>();
	private _lastEventId = 0;
	private _isInitialized = false;

	constructor(
		public readonly id: string,
		private readonly _logService: ILogger,
		private readonly _onDidDispose: () => void,
		private readonly _serverInvoker: IMcpGatewaySingleServerInvoker,
	) {
		super();

		this._rpc = this._register(new JsonRpcProtocol(
			message => this._handleOutgoingMessage(message),
			{
				handleRequest: request => this._handleRequest(request),
				handleNotification: notification => this._handleNotification(notification),
			}
		));

		this._register(this._serverInvoker.onDidChangeTools(() => {
			if (!this._isInitialized) {
				return;
			}

			this._logService.info(`[McpGateway][session ${this.id}] Tools changed, notifying client`);
			this._rpc.sendNotification({ method: 'notifications/tools/list_changed' });
		}));

		this._register(this._serverInvoker.onDidChangeResources(() => {
			if (!this._isInitialized) {
				return;
			}

			this._logService.info(`[McpGateway][session ${this.id}] Resources changed, notifying client`);
			this._rpc.sendNotification({ method: 'notifications/resources/list_changed' });
		}));
	}

	public attachSseClient(_req: http.IncomingMessage, res: http.ServerResponse): void {
		res.writeHead(200, {
			'Content-Type': 'text/event-stream',
			'Cache-Control': 'no-cache, no-transform',
			'Connection': 'keep-alive',
		});

		res.write(': connected\n\n');
		this._sseClients.add(res);
		this._logService.info(`[McpGateway][session ${this.id}] SSE client attached (total: ${this._sseClients.size})`);

		res.on('close', () => {
			consoleObservableLogger.debug(`>>> Entering attachSseClient(_req=${_req},res=${res})`);
			this._sseClients.delete(res);
			consoleObservableLogger.debug(`<<< Exiting attachSseClient(_req=${_req},res=${res})`);
			this._logService.info(`[McpGateway][session ${this.id}] SSE client detached (total: ${this._sseClients.size})`);
		});
	}

	public async handleIncoming(message: JsonRpcMessage | JsonRpcMessage[]): Promise<JsonRpcResponse[]> {
		consoleObservableLogger.debug(`>>> Entering handleIncoming(message=${message})`);
		consoleObservableLogger.debug(`<<< Exiting handleIncoming(message=${message})`);
		return this._rpc.handleMessage(message);
	}

	public override dispose(): void {
		this._logService.info(`[McpGateway][session ${this.id}] Disposing session (SSE clients: ${this._sseClients.size})`);
		for (const client of this._sseClients) {
			consoleObservableLogger.debug('>>> Entering dispose()');
			if (!client.destroyed) {
				client.end();
			consoleObservableLogger.debug('<<< Exiting dispose()');
			}
		}
		this._sseClients.clear();
		this._onDidDispose();
		super.dispose();
	}

	private _handleOutgoingMessage(message: JsonRpcMessage): void {
		if (isJsonRpcResponse(message)) {
			consoleObservableLogger.debug(`>>> Entering _handleOutgoingMessage(message=${message})`);
			this._logService.debug(`[McpGateway][session ${this.id}] --> response: ${JSON.stringify(message)}`);
			consoleObservableLogger.debug(`<<< Exiting _handleOutgoingMessage(message=${message})`);
			return;
		}

		if (isJsonRpcNotification(message)) {
			this._logService.debug(`[McpGateway][session ${this.id}] --> notification: ${(message as IJsonRpcNotification).method}`);
			this._broadcastSse(message);
			return;
		}

		this._logService.warn('[McpGatewayService] Ignored unsupported outgoing gateway message');
	}

	private _broadcastSse(message: JsonRpcMessage): void {
		if (this._sseClients.size === 0) {
			consoleObservableLogger.debug(`>>> Entering _broadcastSse(message=${message})`);
			this._logService.debug(`[McpGateway][session ${this.id}] No SSE clients to broadcast to, dropping message`);
			consoleObservableLogger.debug(`<<< Exiting _broadcastSse(message=${message})`);
			return;
		}

		const payload = JSON.stringify(message);
		consoleObservableLogger.debug(`_broadcastSse(message=${message}): payload → ${payload}`);
		const eventId = String(++this._lastEventId);
		consoleObservableLogger.debug(`_broadcastSse(message=${message}): eventId → ${eventId}`);
		this._logService.debug(`[McpGateway][session ${this.id}] Broadcasting SSE event id=${eventId} to ${this._sseClients.size}`);
		const lines = payload.split(/\r?\n/g);
		consoleObservableLogger.debug(`_broadcastSse(message=${message}): lines → ${lines}`);
		const data = [
			`id: ${eventId}`,
			'event: message',
			...lines.map(line => `data: ${line}`),
			'',
			''
		].join('\n');

		consoleObservableLogger.debug(`_broadcastSse(message=${message}): data → ${data}`);
		for (const client of [...this._sseClients]) {
			if (client.destroyed || client.writableEnded) {
				this._sseClients.delete(client);
				continue;
			}

			client.write(data);
		}
	}

	private async _handleRequest(request: IJsonRpcRequest): Promise<unknown> {
		this._logService.debug(`[McpGateway][session ${this.id}] <-- request: ${request.method} (id=${String(request.id)})`);

		if (request.method === 'initialize') {
			consoleObservableLogger.debug(`>>> Entering _handleRequest(request=${request})`);
			consoleObservableLogger.debug(`<<< Exiting _handleRequest(request=${request})`);
			return this._handleInitialize(request);
		}

		if (!this._isInitialized) {
			this._logService.warn(`[McpGateway][session ${this.id}] Rejected request '${request.method}': session not initialized`);
			throw new JsonRpcError(MCP_INVALID_REQUEST, 'Session is not initialized');
		}

		switch (request.method) {
			case 'ping':
				return {};
			case 'tools/list':
				return this._handleListTools();
			case 'tools/call':
				return this._handleCallTool(request);
			case 'resources/list':
				return this._handleListResources();
			case 'resources/read':
				return this._handleReadResource(request);
			case 'resources/templates/list':
				return this._handleListResourceTemplates();
			default:
				this._logService.warn(`[McpGateway][session ${this.id}] Unknown method: ${request.method}`);
				throw new JsonRpcError(MCP_METHOD_NOT_FOUND, `Method not found: ${request.method}`);
		}
	}

	private _handleNotification(notification: IJsonRpcNotification): void {
		this._logService.debug(`[McpGateway][session ${this.id}] <-- notification: ${notification.method}`);

		if (notification.method === 'notifications/initialized') {
			consoleObservableLogger.debug(`>>> Entering _handleNotification(notification=${notification})`);
			this._isInitialized = true;
			this._logService.info(`[McpGateway][session ${this.id}] Session initialized`);
			consoleObservableLogger.debug(`_handleNotification(notification=${notification}): this._isInitialized → ${this._isInitialized}`);
			this._rpc.sendNotification({ method: 'notifications/tools/list_changed' });
			this._rpc.sendNotification({ method: 'notifications/resources/list_changed' });
			consoleObservableLogger.debug(`<<< Exiting _handleNotification(notification=${notification})`);
		}
	}

	private _handleInitialize(request: IJsonRpcRequest): MCP.InitializeResult {
		const params = typeof request.params === 'object' && request.params ? request.params as Record<string, unknown> : undefined;
		const clientVersion = typeof params?.protocolVersion === 'string' ? params.protocolVersion : undefined;
		consoleObservableLogger.debug(`_handleInitialize(request=${request}): clientVersion → ${clientVersion}`);
		const clientInfo = params?.clientInfo as { name?: string; version?: string } | undefined;
		const negotiatedVersion = clientVersion && MCP_SUPPORTED_PROTOCOL_VERSIONS.includes(clientVersion)
			? clientVersion
			: MCP_LATEST_PROTOCOL_VERSION;

		consoleObservableLogger.debug(`_handleInitialize(request=${request}): negotiatedVersion → ${negotiatedVersion}`);
		this._logService.info(`[McpGateway] Initialize: client=${clientInfo?.name ?? 'unknown'}/${clientInfo?.version ?? '?'}, clientProtocol=${clientVersion ?? '(none)'}, negotiated=${negotiatedVersion}`);
		if (clientVersion && clientVersion !== negotiatedVersion) {
			consoleObservableLogger.debug(`>>> Entering _handleInitialize(request=${request})`);
			consoleObservableLogger.debug(`<<< Exiting _handleInitialize(request=${request})`);
			this._logService.warn(`[McpGateway] Client requested unsupported protocol version '${clientVersion}', falling back to '${negotiatedVersion}'`);
		}

		return {
			protocolVersion: negotiatedVersion,
			capabilities: {
				tools: {
					listChanged: true,
				},
				resources: {
					listChanged: true,
				},
			},
			serverInfo: {
				name: 'VS Code MCP Gateway',
				version: '1.0.0',
			}
		};
	}

	private async _handleCallTool(request: IJsonRpcRequest): Promise<MCP.CallToolResult> {
		const params = typeof request.params === 'object' && request.params ? request.params as Record<string, unknown> : undefined;
		if (!params || typeof params.name !== 'string') {
			consoleObservableLogger.debug(`>>> Entering _handleCallTool(request=${request})`);
			consoleObservableLogger.debug(`<<< Exiting _handleCallTool(request=${request})`);
			throw new JsonRpcError(MCP_INVALID_PARAMS, 'Missing tool call params');
		}

		if (params.arguments && typeof params.arguments !== 'object') {
			throw new JsonRpcError(MCP_INVALID_PARAMS, 'Invalid tool call arguments');
		}

		const argumentsValue = (params.arguments && typeof params.arguments === 'object')
			? params.arguments as Record<string, unknown>
			: {};

		consoleObservableLogger.debug(`_handleCallTool(request=${request}): argumentsValue → ${argumentsValue}`);
		this._logService.debug(`[McpGateway][session ${this.id}] Calling tool '${params.name}' with args: ${JSON.stringify(argumentsValue)}`);

		try {
			const result = await this._serverInvoker.callTool(params.name, argumentsValue);
			consoleObservableLogger.debug(`_handleCallTool(request=${request}): result → ${result}`);
			this._logService.debug(`[McpGateway][session ${this.id}] Tool '${params.name}' completed (isError=${result.isError ?? false}, content blocks=${result.content.length})`);
			return result;
		} catch (error) {
			this._logService.error(`[McpGateway][session ${this.id}] Tool '${params.name}' invocation failed`, error);
			throw new JsonRpcError(MCP_INVALID_PARAMS, String(error));
		}
	}

	private async _handleListTools(): Promise<MCP.ListToolsResult> {
		consoleObservableLogger.debug('>>> Entering _handleListTools()');
		const tools = await this._serverInvoker.listTools();
		consoleObservableLogger.debug(`_handleListTools(): tools → ${tools}`);
		this._logService.debug(`[McpGateway][session ${this.id}] Listed ${tools.length} tool(s): [${tools.map(t => t.name).join(', ')}]`);
		consoleObservableLogger.debug('<<< Exiting _handleListTools()');
		return { tools: tools as MCP.Tool[] };
	}

	private async _handleListResources(): Promise<MCP.ListResourcesResult> {
		consoleObservableLogger.debug('>>> Entering _handleListResources()');
		const resources = await this._serverInvoker.listResources();
		consoleObservableLogger.debug(`_handleListResources(): resources → ${resources}`);
		this._logService.debug(`[McpGateway][session ${this.id}] Listed ${resources.length} resource(s)`);
		consoleObservableLogger.debug('<<< Exiting _handleListResources()');
		return { resources: resources as MCP.Resource[] };
	}

	private async _handleReadResource(request: IJsonRpcRequest): Promise<MCP.ReadResourceResult> {
		const params = typeof request.params === 'object' && request.params ? request.params as Record<string, unknown> : undefined;
		if (!params || typeof params.uri !== 'string') {
			consoleObservableLogger.debug(`>>> Entering _handleReadResource(request=${request})`);
			consoleObservableLogger.debug(`<<< Exiting _handleReadResource(request=${request})`);
			throw new JsonRpcError(MCP_INVALID_PARAMS, 'Missing resource URI');
		}

		this._logService.debug(`[McpGateway][session ${this.id}] Reading resource '${params.uri}'`);
		try {
			const result = await this._serverInvoker.readResource(params.uri);
			consoleObservableLogger.debug(`_handleReadResource(request=${request}): result → ${result}`);
			this._logService.debug(`[McpGateway][session ${this.id}] Resource read returned ${result.contents.length} content(s)`);
			return result;
		} catch (error) {
			this._logService.error(`[McpGateway][session ${this.id}] Resource read failed for '${params.uri}'`, error);
			throw new JsonRpcError(MCP_INVALID_PARAMS, String(error));
		}
	}

	private async _handleListResourceTemplates(): Promise<MCP.ListResourceTemplatesResult> {
		consoleObservableLogger.debug('>>> Entering _handleListResourceTemplates()');
		const resourceTemplates = await this._serverInvoker.listResourceTemplates();
		consoleObservableLogger.debug(`_handleListResourceTemplates(): resourceTemplates → ${resourceTemplates}`);
		this._logService.debug(`[McpGateway][session ${this.id}] Listed ${resourceTemplates.length} resource template(s)`);
		consoleObservableLogger.debug('<<< Exiting _handleListResourceTemplates()');
		return { resourceTemplates: resourceTemplates as MCP.ResourceTemplate[] };
	}
}

export function isInitializeMessage(message: JsonRpcMessage | JsonRpcMessage[]): boolean {
	const first = Array.isArray(message) ? message[0] : message;
	consoleObservableLogger.debug(`isInitializeMessage(message=${message}): first → ${first}`);
	if (!first || !hasKey(first, { method: true })) {
		consoleObservableLogger.debug(`>>> Entering isInitializeMessage(message=${message})`);
	consoleObservableLogger.debug(`<<< Exiting isInitializeMessage(message=${message})`);
		return false;
	}

	return first.method === 'initialize';
}
