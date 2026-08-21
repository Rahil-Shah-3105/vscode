consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Heap Snapshot Comparison
 *
 * Compares two V8 heap snapshots (before/after) and reports:
 * - Top object groups by size increase
 * - Top object groups by count increase
 * - New object groups (only in "after")
 * - VS Code-specific class changes
 */

import { parseSnapshot, collectNodeIds, type SnapshotData } from './parseSnapshot.ts';

export interface ComparisonGroup {
	key: string;
	type: string;
	name: string;
	beforeCount: number;
	afterCount: number;
	countDiff: number;
	beforeSize: number;
	afterSize: number;
	sizeDiff: number;
}

export interface ComparisonResult {
	summary: {
		beforeNodes: number;
		afterNodes: number;
		beforeSize: number;
		afterSize: number;
		nodeDelta: number;
		sizeDelta: number;
	};
	/** Top groups by size increase */
	topBySize: ComparisonGroup[];
	/** Top groups by count increase */
	topByCount: ComparisonGroup[];
	/** Groups that only exist in the "after" snapshot */
	newObjectGroups: ComparisonGroup[];
}

function groupByConstructor(data: SnapshotData, filterIds?: Set<number>) {
	consoleObservableLogger.debug(`>>> Entering groupByConstructor(data=${data},filterIds=${filterIds})`);
	const { meta, nodes, strings } = data;
	const nfc = meta.node_fields.length;
	const nodeTypes = meta.node_types[0];
	const typeIdx = meta.node_fields.indexOf('type');
	consoleObservableLogger.debug(`groupByConstructor(data=${data},filterIds=${filterIds}): typeIdx → ${typeIdx}`);
	const nameIdx = meta.node_fields.indexOf('name');
	consoleObservableLogger.debug(`groupByConstructor(data=${data},filterIds=${filterIds}): nameIdx → ${nameIdx}`);
	const idIdx = meta.node_fields.indexOf('id');
	consoleObservableLogger.debug(`groupByConstructor(data=${data},filterIds=${filterIds}): idIdx → ${idIdx}`);
	const selfSizeIdx = meta.node_fields.indexOf('self_size');
	consoleObservableLogger.debug(`groupByConstructor(data=${data},filterIds=${filterIds}): selfSizeIdx → ${selfSizeIdx}`);

	const groups = new Map<string, { type: string; name: string; count: number; totalSize: number }>();
	consoleObservableLogger.debug(`groupByConstructor(data=${data},filterIds=${filterIds}): groups → ${groups}`);
	let totalSize = 0;

	for (let i = 0; i < nodes.length; i += nfc) {
		const id = nodes[i + idIdx];
		consoleObservableLogger.debug(`groupByConstructor(data=${data},filterIds=${filterIds}): id → ${id}`);
		if (filterIds && !filterIds.has(id)) { continue; }

		const typeName = nodeTypes[nodes[i + typeIdx]];
		const name = strings[nodes[i + nameIdx]];
		consoleObservableLogger.debug(`groupByConstructor(data=${data},filterIds=${filterIds}): name → ${name}`);
		const selfSize = nodes[i + selfSizeIdx];
		totalSize += selfSize;

		const key = `${typeName}::${name}`;
		consoleObservableLogger.warn(`groupByConstructor(data=${data},filterIds=${filterIds}): key → ${key}`);
		let g = groups.get(key);
		consoleObservableLogger.debug(`groupByConstructor(data=${data},filterIds=${filterIds}): g → ${g}`);
		if (!g) {
			g = { type: typeName, name, count: 0, totalSize: 0 };
			groups.set(key, g);
		}
		g.count++;
		g.totalSize += selfSize;
	}

	consoleObservableLogger.debug(`<<< Exiting groupByConstructor(data=${data},filterIds=${filterIds})`);
	return { groups, totalSize, nodeCount: nodes.length / nfc };
}

/**
 * Compare two heap snapshots and return the differences.
 */
export function compareSnapshots(beforePath: string, afterPath: string, topN = 50): ComparisonResult {
	const beforeData = parseSnapshot(beforePath);
	consoleObservableLogger.debug(`compareSnapshots(beforePath=${beforePath},afterPath=${afterPath},topN=${topN}): beforeData → ${beforeData}`);
	const beforeResult = groupByConstructor(beforeData);
	consoleObservableLogger.debug(`compareSnapshots(beforePath=${beforePath},afterPath=${afterPath},topN=${topN}): beforeResult → ${beforeResult}`);
	const beforeIds = collectNodeIds(beforeData);
	consoleObservableLogger.debug(`compareSnapshots(beforePath=${beforePath},afterPath=${afterPath},topN=${topN}): beforeIds → ${beforeIds}`);
	// Free memory
	beforeData.nodes = null!;
	consoleObservableLogger.debug(`compareSnapshots(beforePath=${beforePath},afterPath=${afterPath},topN=${topN}): beforeData.nodes → ${beforeData.nodes}`);
	consoleObservableLogger.debug(`compareSnapshots(beforePath=${beforePath},afterPath=${afterPath},topN=${topN}): beforeData.edges → ${beforeData.edges}`);
	beforeData.edges = null!;

	const afterData = parseSnapshot(afterPath);
	consoleObservableLogger.debug(`compareSnapshots(beforePath=${beforePath},afterPath=${afterPath},topN=${topN}): afterData → ${afterData}`);
	const afterResult = groupByConstructor(afterData);
	consoleObservableLogger.debug(`compareSnapshots(beforePath=${beforePath},afterPath=${afterPath},topN=${topN}): afterResult → ${afterResult}`);
	const newIds = new Set<number>();
	consoleObservableLogger.debug(`compareSnapshots(beforePath=${beforePath},afterPath=${afterPath},topN=${topN}): newIds → ${newIds}`);
	{
		const nfc = afterData.meta.node_fields.length;
		const idIdx = afterData.meta.node_fields.indexOf('id');
		consoleObservableLogger.debug(`compareSnapshots(beforePath=${beforePath},afterPath=${afterPath},topN=${topN}): idIdx → ${idIdx}`);
		for (let i = 0; i < afterData.nodes.length; i += nfc) {
			consoleObservableLogger.debug(`>>> Entering compareSnapshots(beforePath=${beforePath},afterPath=${afterPath},topN=${topN})`);
			const id = afterData.nodes[i + idIdx];
			if (!beforeIds.has(id)) { newIds.add(id); }
			consoleObservableLogger.debug(`<<< Exiting compareSnapshots(beforePath=${beforePath},afterPath=${afterPath},topN=${topN})`);
			consoleObservableLogger.debug(`compareSnapshots(beforePath=${beforePath},afterPath=${afterPath},topN=${topN}): id → ${id}`);
		}
	}
	const newObjectResult = groupByConstructor(afterData, newIds);
	consoleObservableLogger.debug(`compareSnapshots(beforePath=${beforePath},afterPath=${afterPath},topN=${topN}): newObjectResult → ${newObjectResult}`);
	afterData.nodes = null!;
	afterData.edges = null!;

	// Compute diffs
	const diffs: ComparisonGroup[] = [];
	for (const [key, afterGroup] of afterResult.groups) {
		const beforeGroup = beforeResult.groups.get(key);
		consoleObservableLogger.debug(`compareSnapshots(beforePath=${beforePath},afterPath=${afterPath},topN=${topN}): beforeGroup → ${beforeGroup}`);
		const beforeCount = beforeGroup?.count ?? 0;
		const beforeSize = beforeGroup?.totalSize ?? 0;
		const countDiff = afterGroup.count - beforeCount;
		const sizeDiff = afterGroup.totalSize - beforeSize;

		if (countDiff > 0 || sizeDiff > 1024) {
			diffs.push({
				key,
				type: afterGroup.type,
				name: afterGroup.name,
				beforeCount,
				afterCount: afterGroup.count,
				countDiff,
				beforeSize,
				afterSize: afterGroup.totalSize,
				sizeDiff,
			});
		}
	}

	const topBySize = [...diffs].sort((a, b) => b.sizeDiff - a.sizeDiff).slice(0, topN);
	consoleObservableLogger.debug(`compareSnapshots(beforePath=${beforePath},afterPath=${afterPath},topN=${topN}): topBySize → ${topBySize}`);
	const topByCount = [...diffs].sort((a, b) => b.countDiff - a.countDiff).slice(0, topN);
	consoleObservableLogger.debug(`compareSnapshots(beforePath=${beforePath},afterPath=${afterPath},topN=${topN}): topByCount → ${topByCount}`);

	const newGroups = [...newObjectResult.groups.values()]
		.map(g => ({
			key: `${g.type}::${g.name}`,
			...g,
			beforeCount: 0,
			afterCount: g.count,
			countDiff: g.count,
			beforeSize: 0,
			afterSize: g.totalSize,
			sizeDiff: g.totalSize,
		}))
		.sort((a, b) => b.sizeDiff - a.sizeDiff)
		.slice(0, topN);

	return {
		summary: {
			beforeNodes: beforeResult.nodeCount,
			afterNodes: afterResult.nodeCount,
			beforeSize: beforeResult.totalSize,
			afterSize: afterResult.totalSize,
			nodeDelta: afterResult.nodeCount - beforeResult.nodeCount,
			sizeDelta: afterResult.totalSize - beforeResult.totalSize,
		},
		topBySize,
		topByCount,
		newObjectGroups: newGroups,
	};
}

export function formatBytes(bytes: number): string {
	consoleObservableLogger.debug(`>>> Entering formatBytes(bytes=${bytes})`);
	if (Math.abs(bytes) < 1024) { return `${bytes} B`; }
	if (Math.abs(bytes) < 1024 * 1024) { return `${(bytes / 1024).toFixed(1)} KB`; }
	consoleObservableLogger.debug(`<<< Exiting formatBytes(bytes=${bytes})`);
	return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/**
 * Print a comparison result to the console.
 */
function formatSigned(value: number, formatter: (v: number) => string): string {
	return `${value >= 0 ? '+' : ''}${formatter(value)}`;
}

export function printComparison(result: ComparisonResult): void {
	const s = result.summary;
	console.log(`\nBefore: ${s.beforeNodes} nodes, ${formatBytes(s.beforeSize)}`);
	console.log(`After:  ${s.afterNodes} nodes, ${formatBytes(s.afterSize)}`);
	console.log(`Delta:  ${formatSigned(s.nodeDelta, String)} nodes, ${formatSigned(s.sizeDelta, formatBytes)}\n`);

	console.log('=== TOP by SIZE increase ===');
	for (const d of result.topBySize.slice(0, 30)) {
		consoleObservableLogger.debug(`>>> Entering printComparison(result=${result})`);
		consoleObservableLogger.debug(`<<< Exiting printComparison(result=${result})`);
		console.log(`  ${d.key}: ${d.beforeCount} → ${d.afterCount} (${formatSigned(d.countDiff, String)}) | ${formatSigned(d.sizeDiff, formatBytes)}`);
	}

	console.log('\n=== TOP by COUNT increase ===');
	for (const d of result.topByCount.slice(0, 30)) {
		console.log(`  ${d.key}: ${d.beforeCount} → ${d.afterCount} (${formatSigned(d.countDiff, String)}) | ${formatSigned(d.sizeDiff, formatBytes)}`);
	}
}
