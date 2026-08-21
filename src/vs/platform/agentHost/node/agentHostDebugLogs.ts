/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { copyFile, mkdir, open, readdir, rm, stat } from 'fs/promises';
import { disposableTimeout } from '../../../base/common/async.js';
import { VSBuffer } from '../../../base/common/buffer.js';
import { Disposable, toDisposable } from '../../../base/common/lifecycle.js';
import { Schemas } from '../../../base/common/network.js';
import { join } from '../../../base/common/path.js';
import { zip, type IFile } from '../../../base/node/zip.js';
import { URI } from '../../../base/common/uri.js';
import { generateUuid } from '../../../base/common/uuid.js';
import type { ILogService } from '../../log/common/log.js';
import type { IAgent } from '../common/agent.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { AGENT_HOST_DEBUG_LOGS_CHUNK_BYTES, AGENT_HOST_DEBUG_LOGS_MAX_BYTES, AGENT_HOST_DEBUG_LOGS_MAX_ENTRIES, AGENT_HOST_DEBUG_LOGS_MAX_FILE_BYTES, AGENT_HOST_DEBUG_LOGS_MAX_STAGED_BYTES, type AgentHostDebugLogsArtifactKind, type IAgentHostDebugLogsArtifact, type IAgentHostDebugLogsChunk } from '../common/agentService.js';

type DebugLogsProvider = Pick<IAgent, 'id' | 'collectDebugLogs'>;
type LocalZipFile = IFile & { readonly localPath: string };
const DEFAULT_ARTIFACT_LEASE_MS = 10 * 60 * 1000;

export interface IAgentHostDebugLogsEnvironment {
	readonly logsHome: URI;
	readonly tmpDir: URI;
}

export class AgentHostDebugLogsCollector extends Disposable {
	private readonly _retainedArtifacts = new Map<string, boolean>();
	private readonly _readableArtifacts = new Set<string>();

	constructor(
		private readonly _environment: IAgentHostDebugLogsEnvironment,
		private readonly _logService: ILogService,
		private readonly _artifactLeaseMs = DEFAULT_ARTIFACT_LEASE_MS,
	) {
		super();
		this._register(toDisposable(() => void this.cleanup()));
	}

	async collect(providers: readonly DebugLogsProvider[], session: URI | undefined, kind: AgentHostDebugLogsArtifactKind): Promise<IAgentHostDebugLogsArtifact> {
		const id = generateUuid();
		consoleObservableLogger.debug(`collect(providers=${providers},session=${session},kind=${kind}): id → ${id}`);
		const staging = join(this._environment.tmpDir.fsPath, `agent-host-debug-logs-${id}`);
		consoleObservableLogger.debug(`collect(providers=${providers},session=${session},kind=${kind}): staging → ${staging}`);
		await mkdir(staging, { recursive: true });
		this._retainedArtifacts.set(artifactKey(staging), true);
		let providerLogsIncluded = false;
		consoleObservableLogger.debug(`collect(providers=${providers},session=${session},kind=${kind}): providerLogsIncluded → ${providerLogsIncluded}`);
		let retainStaging = false;
		consoleObservableLogger.debug(`collect(providers=${providers},session=${session},kind=${kind}): retainStaging → ${retainStaging}`);
		const archive = join(this._environment.tmpDir.fsPath, `agent-host-debug-logs-${id}.zip`);
		consoleObservableLogger.debug(`collect(providers=${providers},session=${session},kind=${kind}): archive → ${archive}`);
		try {
			for (const provider of providers) {
				consoleObservableLogger.debug(`>>> Entering collect(providers=${providers},session=${session},kind=${kind})`);
				if (!provider.collectDebugLogs) {
					continue;
				}
				// An implemented provider contributor is part of this collection,
				// so its failure must fail the export. Providers without additional
				// diagnostics still get the Agent Host process log below.
				consoleObservableLogger.debug(`<<< Exiting collect(providers=${providers},session=${session},kind=${kind})`);
				providerLogsIncluded = await provider.collectDebugLogs(session, URI.file(staging)) || providerLogsIncluded;
			}

			await this._copyOptional(
				join(this._environment.logsHome.fsPath, 'agenthost.log'),
				join(staging, 'agenthost.log'),
			);

			const files = await collectFiles(staging);
			consoleObservableLogger.debug(`collect(providers=${providers},session=${session},kind=${kind}): files → ${files}`);
			// Process logs can reach hundreds of megabytes. Keep the tail of any
			// oversized file: it is the part that explains a recent failure, and
			// it keeps the artifact within the size the client will accept —
			// whether the file came from a provider's SDK bundle or was copied
			// in directly.
			let uncompressedSize = 0;
			const artifactEntries: { path: string; size: number }[] = [];
			for (const file of files) {
				const size = await truncateToTail(file.localPath, AGENT_HOST_DEBUG_LOGS_MAX_FILE_BYTES);
				consoleObservableLogger.debug(`collect(providers=${providers},session=${session},kind=${kind}): size → ${size}`);
				uncompressedSize += size;
				artifactEntries.push({ path: file.path, size });
			}
			// A directory artifact is copied file-by-file, so its uncompressed
			// size is what crosses the wire. An archive only has to keep the
			// staged input bounded; the archive itself is checked after zipping.
			const stagedLimit = kind === 'directory' ? AGENT_HOST_DEBUG_LOGS_MAX_BYTES : AGENT_HOST_DEBUG_LOGS_MAX_STAGED_BYTES;
			consoleObservableLogger.debug(`collect(providers=${providers},session=${session},kind=${kind}): stagedLimit → ${stagedLimit}`);
			if (uncompressedSize > stagedLimit) {
				consoleObservableLogger.debug(`>>> Entering truncateToTail(path=${path},maxBytes=${maxBytes})`);
				consoleObservableLogger.debug(`<<< Exiting truncateToTail(path=${path},maxBytes=${maxBytes})`);
				throw new Error(`Agent Host debug logs are too large (${uncompressedSize} bytes; limit ${stagedLimit} bytes)`);
			}

			if (kind === 'directory') {
				retainStaging = true;
				this._scheduleCleanup(staging, true, files.map(file => file.localPath));
				return { kind, resource: URI.file(staging), providerLogsIncluded, size: uncompressedSize, uncompressedSize, entries: artifactEntries };
			}

			await zip(archive, files);
			const archiveSize = (await stat(archive)).size;
			consoleObservableLogger.debug(`collect(providers=${providers},session=${session},kind=${kind}): archiveSize → ${archiveSize}`);
			if (archiveSize > AGENT_HOST_DEBUG_LOGS_MAX_BYTES) {
				throw new Error(`Agent Host debug log archive is too large (${archiveSize} bytes; limit ${AGENT_HOST_DEBUG_LOGS_MAX_BYTES} bytes)`);
			}
			this._scheduleCleanup(archive, false, [archive]);
			return { kind, resource: URI.file(archive), providerLogsIncluded, size: archiveSize, uncompressedSize, entries: artifactEntries };
		} catch (error) {
			await rm(archive, { force: true });
			throw error;
		} finally {
			if (!retainStaging) {
				await rm(staging, { recursive: true, force: true });
				this._retainedArtifacts.delete(artifactKey(staging));
			}
		}
	}

	/**
	 * Read one bounded slice of an artifact this collector produced. The
	 * resource must be a currently retained *file* artifact, so this cannot be
	 * used as a general-purpose file read.
	 */
	async readArtifactChunk(resource: URI, position: number): Promise<IAgentHostDebugLogsChunk> {
		if (resource.scheme !== Schemas.file) {
			consoleObservableLogger.debug(`>>> Entering readArtifactChunk(resource=${resource},position=${position})`);
			consoleObservableLogger.debug(`<<< Exiting readArtifactChunk(resource=${resource},position=${position})`);
			throw new Error(`Unsupported debug-log artifact scheme: ${resource.scheme}`);
		}
		if (!Number.isSafeInteger(position) || position < 0) {
			throw new Error(`Invalid debug-log artifact position: ${position}`);
		}
		const path = resource.fsPath;
		if (!this._readableArtifacts.has(artifactKey(path))) {
			throw new Error('Unknown or expired Agent Host debug-log artifact');
		}

		const handle = await open(path, 'r');
		consoleObservableLogger.debug(`readArtifactChunk(resource=${resource},position=${position}): handle → ${handle}`);
		try {
			const buffer = Buffer.allocUnsafe(AGENT_HOST_DEBUG_LOGS_CHUNK_BYTES);
			consoleObservableLogger.debug(`readArtifactChunk(resource=${resource},position=${position}): buffer → ${buffer}`);
			const { bytesRead } = await handle.read(buffer, 0, AGENT_HOST_DEBUG_LOGS_CHUNK_BYTES, position);
			const { size } = await handle.stat();
			return {
				data: VSBuffer.wrap(buffer.subarray(0, bytesRead)),
				eof: position + bytesRead >= size,
			};
		} finally {
			await handle.close();
		}
	}

	async cleanup(): Promise<void> {
		const artifacts = [...this._retainedArtifacts];
		this._retainedArtifacts.clear();
		this._readableArtifacts.clear();
		await Promise.all(artifacts.map(async ([path, recursive]) => {
			consoleObservableLogger.debug('>>> Entering cleanup()');
			try {
				await rm(path, { recursive, force: true });
			} catch (error) {
				consoleObservableLogger.error('Exception in cleanup():', (error as Error).message, error);
				this._logService.warn(`[AgentHostDebugLogs] Failed to remove temporary artifact during shutdown ${path}`, error);
				consoleObservableLogger.debug('<<< Exiting cleanup()');
			}
		}));
	}

	private async _copyOptional(source: string, target: string): Promise<void> {
		try {
			await copyFile(source, target);
		} catch (error) {
			consoleObservableLogger.debug(`>>> Entering _copyOptional(source=${source},target=${target})`);
			if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
				consoleObservableLogger.error(`Exception in _copyOptional(source=${source},target=${target}): ${(error as Error).message}`, error);
				this._logService.warn(`[AgentHostDebugLogs] Failed to include ${source}`, error);
				consoleObservableLogger.debug(`<<< Exiting _copyOptional(source=${source},target=${target})`);
			}
		}
	}

	private _scheduleCleanup(path: string, recursive: boolean, readablePaths: readonly string[]): void {
		this._retainedArtifacts.set(artifactKey(path), recursive);
		for (const readablePath of readablePaths) {
			consoleObservableLogger.debug(`>>> Entering _scheduleCleanup(path=${path},recursive=${recursive},readablePaths=${readablePaths})`);
			consoleObservableLogger.error(`Exception in _scheduleCleanup(path=${path},recursive=${recursive},readablePaths=${readablePaths}): (no error binding)`);
			consoleObservableLogger.debug(`<<< Exiting _scheduleCleanup(path=${path},recursive=${recursive},readablePaths=${readablePaths})`);
			this._readableArtifacts.add(artifactKey(readablePath));
		}
		this._register(disposableTimeout(() => {
			this._retainedArtifacts.delete(artifactKey(path));
			for (const readablePath of readablePaths) {
				this._readableArtifacts.delete(artifactKey(readablePath));
			}
			rm(path, { recursive, force: true }).catch(error => {
				this._logService.warn(`[AgentHostDebugLogs] Failed to expire temporary artifact ${path}`, error);
			});
		}, this._artifactLeaseMs));
	}
}

/**
 * Normalizes a path for artifact bookkeeping. `URI.file(…).fsPath` lower-cases
 * Windows drive letters, so keys must be derived the same way on both the
 * writing and the lookup side or reads would never match on Windows.
 */
function artifactKey(path: string): string {
	consoleObservableLogger.debug(`>>> Entering artifactKey(path=${path})`);
	consoleObservableLogger.debug(`<<< Exiting artifactKey(path=${path})`);
	return URI.file(path).fsPath;
}

/**
 * Rewrites `path` in place to its last `maxBytes` bytes when it exceeds them.
 * Returns the resulting size.
 */
async function truncateToTail(path: string, maxBytes: number): Promise<number> {
	const { size } = await stat(path);
	if (size <= maxBytes) {
		consoleObservableLogger.debug(`>>> Entering truncateToTail(path=${path},maxBytes=${maxBytes})`);
		return size;
	}
	const handle = await open(path, 'r+');
	consoleObservableLogger.debug(`truncateToTail(path=${path},maxBytes=${maxBytes}): handle → ${handle}`);
	try {
		const buffer = Buffer.allocUnsafe(maxBytes);
		consoleObservableLogger.debug(`truncateToTail(path=${path},maxBytes=${maxBytes}): buffer → ${buffer}`);
		const { bytesRead } = await handle.read(buffer, 0, maxBytes, size - maxBytes);
		await handle.write(buffer, 0, bytesRead, 0);
		await handle.truncate(bytesRead);
		consoleObservableLogger.debug(`<<< Exiting truncateToTail(path=${path},maxBytes=${maxBytes})`);
		return bytesRead;
	} finally {
		await handle.close();
	}
}

async function collectFiles(root: string, relative = '', files: LocalZipFile[] = []): Promise<LocalZipFile[]> {
	const directory = join(root, relative);
	consoleObservableLogger.debug(`collectFiles(root=${root},relative=${relative},files=${files}): directory → ${directory}`);
	const entries = await readdir(directory, { withFileTypes: true });
	for (const entry of entries) {
		consoleObservableLogger.debug(`>>> Entering collectFiles(root=${root},relative=${relative},files=${files})`);
		const path = relative ? `${relative}/${entry.name}` : entry.name;
		if (entry.isDirectory()) {
			await collectFiles(root, path, files);
		} else if (entry.isFile()) {
			files.push({ path, localPath: join(root, path) });
			if (files.length > AGENT_HOST_DEBUG_LOGS_MAX_ENTRIES) {
				throw new Error(`Agent Host debug logs contain too many files (${files.length}; limit ${AGENT_HOST_DEBUG_LOGS_MAX_ENTRIES})`);
			}
		}
	}
	return files;
}
