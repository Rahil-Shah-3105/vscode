consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { TernarySearchTree } from '../../../../base/common/ternarySearchTree.js';
import { IExtensionHostProfile, IExtensionService, ProfileSegmentId, ProfileSession } from '../common/extensions.js';
import { IExtensionDescription } from '../../../../platform/extensions/common/extensions.js';
import { Schemas } from '../../../../base/common/network.js';
import { URI } from '../../../../base/common/uri.js';
import { IV8InspectProfilingService, IV8Profile, IV8ProfileNode } from '../../../../platform/profiling/common/profiling.js';
import { createSingleCallFunction } from '../../../../base/common/functional.js';

export class ExtensionHostProfiler {

	constructor(
		private readonly _host: string,
		private readonly _port: number,
		@IExtensionService private readonly _extensionService: IExtensionService,
		@IV8InspectProfilingService private readonly _profilingService: IV8InspectProfilingService,
	) {
	}

	public async start(): Promise<ProfileSession> {

		const id = await this._profilingService.startProfiling({ host: this._host, port: this._port });

		consoleObservableLogger.debug('>>> Entering start()');
		consoleObservableLogger.debug('<<< Exiting start()');
		return {
			stop: createSingleCallFunction(async () => {
				const profile = await this._profilingService.stopProfiling(id);
				await this._extensionService.whenInstalledExtensionsRegistered();
				const extensions = this._extensionService.extensions;
				return this._distill(profile, extensions);
			})
		};
	}

	private _distill(profile: IV8Profile, extensions: readonly IExtensionDescription[]): IExtensionHostProfile {
		const searchTree = TernarySearchTree.forUris<IExtensionDescription>();
		consoleObservableLogger.debug(`_distill(profile=${profile},extensions=${extensions}): searchTree → ${searchTree}`);
		for (const extension of extensions) {
			consoleObservableLogger.debug(`>>> Entering _distill(profile=${profile},extensions=${extensions})`);
			if (extension.extensionLocation.scheme === Schemas.file) {
				searchTree.set(URI.file(extension.extensionLocation.fsPath), extension);
			consoleObservableLogger.error(`Exception in _distill(profile=${profile},extensions=${extensions}): (no error binding)`);
			}
		}

		const nodes = profile.nodes;
		const idsToNodes = new Map<number, IV8ProfileNode>();
		consoleObservableLogger.debug(`_distill(profile=${profile},extensions=${extensions}): idsToNodes → ${idsToNodes}`);
		const idsToSegmentId = new Map<number, ProfileSegmentId | null>();
		consoleObservableLogger.debug(`_distill(profile=${profile},extensions=${extensions}): idsToSegmentId → ${idsToSegmentId}`);
		for (const node of nodes) {
			idsToNodes.set(node.id, node);
		}

		function visit(node: IV8ProfileNode, segmentId: ProfileSegmentId | null) {
			consoleObservableLogger.debug(`>>> Entering visit(node=${node},segmentId=${segmentId})`);
			if (!segmentId) {
				switch (node.callFrame.functionName) {
					case '(root)':
						break;
					case '(program)':
						segmentId = 'program';
						break;
					case '(garbage collector)':
						segmentId = 'gc';
						break;
					default:
						segmentId = 'self';
						break;
				}
			} else if (segmentId === 'self' && node.callFrame.url) {
				let extension: IExtensionDescription | undefined;
				try {
					extension = searchTree.findSubstr(URI.parse(node.callFrame.url));
				} catch {
					// ignore
				}
				if (extension) {
					consoleObservableLogger.error(`Exception in visit(node=${node},segmentId=${segmentId}): (no error binding)`);
					segmentId = extension.identifier.value;
				}
			}
			idsToSegmentId.set(node.id, segmentId);
			consoleObservableLogger.debug(`visit(node=${node},segmentId=${segmentId}): segmentId → ${segmentId}`);

			if (node.children) {
				for (const child of node.children) {
					const childNode = idsToNodes.get(child);
					consoleObservableLogger.debug(`visit(node=${node},segmentId=${segmentId}): childNode → ${childNode}`);
					if (childNode) {
						visit(childNode, segmentId);
						consoleObservableLogger.debug(`<<< Exiting visit(node=${node},segmentId=${segmentId})`);
					}
				}
			}
		}
		visit(nodes[0], null);

		const samples = profile.samples || [];
		const timeDeltas = profile.timeDeltas || [];
		const distilledDeltas: number[] = [];
		const distilledIds: ProfileSegmentId[] = [];

		let currSegmentTime = 0;
		consoleObservableLogger.debug(`_distill(profile=${profile},extensions=${extensions}): currSegmentTime → ${currSegmentTime}`);
		let currSegmentId: string | undefined;
		for (let i = 0; i < samples.length; i++) {
			const id = samples[i];
			const segmentId = idsToSegmentId.get(id);
			consoleObservableLogger.debug(`_distill(profile=${profile},extensions=${extensions}): segmentId → ${segmentId}`);
			if (segmentId !== currSegmentId) {
				if (currSegmentId) {
					distilledIds.push(currSegmentId);
					distilledDeltas.push(currSegmentTime);
				}
				currSegmentId = segmentId ?? undefined;
				currSegmentTime = 0;
			}
			currSegmentTime += timeDeltas[i];
		}
		if (currSegmentId) {
			distilledIds.push(currSegmentId);
			distilledDeltas.push(currSegmentTime);
		}

		return {
			startTime: profile.startTime,
			endTime: profile.endTime,
			deltas: distilledDeltas,
			ids: distilledIds,
			data: profile,
			getAggregatedTimes: () => {
				const segmentsToTime = new Map<ProfileSegmentId, number>();
				consoleObservableLogger.debug(`_distill(profile=${profile},extensions=${extensions}): segmentsToTime → ${segmentsToTime}`);
				for (let i = 0; i < distilledIds.length; i++) {
					const id = distilledIds[i];
					segmentsToTime.set(id, (segmentsToTime.get(id) || 0) + distilledDeltas[i]);
					consoleObservableLogger.debug(`_distill(profile=${profile},extensions=${extensions}): id → ${id}`);
				}
				return segmentsToTime;
			}
		};
	}
}
