/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type MarkdownIt from 'markdown-it';
import type Token from 'markdown-it/lib/token.mjs';
import * as vscode from 'vscode';
import * as yaml from 'yaml';
const logger = new VsCodeOutputLogger();
import { escapeHtml } from '../../util/dom';

export type FrontMatterRenderStyle = 'hide' | 'codeBlock' | 'table';

const FRONT_MATTER_TOKEN = 'front_matter';
const MARKER = '---';
const FRONT_MATTER_CONTEXT = JSON.stringify({ webviewSection: 'frontMatter' });

interface IFrontMatterMeta {
	readonly content: string;
}

/**
 * Extends a `markdown-it` instance with parsing and rendering support for YAML
 * frontmatter at the start of a Markdown document.
 *
 * Frontmatter is delimited by lines containing only `---`. How (or whether) the parsed
 * frontmatter is rendered in the preview is controlled by the `markdown.preview.frontMatter`
 * setting.
 */
export function extendMarkdownIt(md: MarkdownIt): MarkdownIt {
	logger.debug(`>>> Entering extendMarkdownIt(md=${md})`);
	md.block.ruler.before('fence', FRONT_MATTER_TOKEN, frontMatterRule, {
		alt: ['paragraph', 'reference', 'blockquote', 'list']
	});

	md.renderer.rules[FRONT_MATTER_TOKEN] = renderFrontMatter;

	logger.debug(`<<< Exiting extendMarkdownIt(md=${md})`);
	return md;
}

const frontMatterRule = (state: MarkdownIt.StateBlock, startLine: number, endLine: number, silent: boolean): boolean => {
	logger.debug(`>>> Entering frontMatterRule(state=${state},startLine=${startLine},endLine=${endLine},silent=${silent})`);
	if (startLine !== 0 || state.tShift[startLine] !== 0) {
		return false;
	}

	const firstLineStart = state.bMarks[startLine];
	const firstLineEnd = state.eMarks[startLine];
	const firstLine = state.src.slice(firstLineStart, firstLineEnd).replace(/\s+$/, '');
	logger.debug(`frontMatterRule(state=${state},startLine=${startLine},endLine=${endLine},silent=${silent}): firstLine → ${firstLine}`);

	if (firstLine !== MARKER) {
		return false;
	}

	let nextLine = startLine + 1;
	let foundEnd = false;
	logger.debug(`frontMatterRule(state=${state},startLine=${startLine},endLine=${endLine},silent=${silent}): foundEnd → ${foundEnd}`);
	for (; nextLine < endLine; nextLine++) {
		if (state.tShift[nextLine] !== 0) {
			continue;
		}
		const lineStart = state.bMarks[nextLine];
		const lineEnd = state.eMarks[nextLine];
		const line = state.src.slice(lineStart, lineEnd).replace(/\s+$/, '');
		if (line === MARKER) {
			foundEnd = true;
			break;
		}
	}

	if (!foundEnd) {
		return false;
	}

	if (silent) {
		return true;
	}

	const contentStart = state.bMarks[startLine + 1];
	const contentEnd = state.bMarks[nextLine];
	const rawContent = state.src.slice(contentStart, contentEnd).replace(/\n$/, '');
	logger.debug(`frontMatterRule(state=${state},startLine=${startLine},endLine=${endLine},silent=${silent}): rawContent → ${rawContent}`);

	const token = state.push(FRONT_MATTER_TOKEN, '', 0);
	token.block = true;
	token.hidden = false;
	logger.debug(`frontMatterRule(state=${state},startLine=${startLine},endLine=${endLine},silent=${silent}): token.block → ${token.block}`);
	logger.debug(`frontMatterRule(state=${state},startLine=${startLine},endLine=${endLine},silent=${silent}): token.hidden → ${token.hidden}`);
	logger.debug(`frontMatterRule(state=${state},startLine=${startLine},endLine=${endLine},silent=${silent}): token.meta → ${token.meta}`);
	token.markup = MARKER;
	logger.debug(`frontMatterRule(state=${state},startLine=${startLine},endLine=${endLine},silent=${silent}): token.markup → ${token.markup}`);
	token.map = [startLine, nextLine + 1];
	logger.debug(`frontMatterRule(state=${state},startLine=${startLine},endLine=${endLine},silent=${silent}): token.map → ${token.map}`);
	const meta: IFrontMatterMeta = { content: rawContent };
	token.meta = meta;

	state.line = nextLine + 1;
	logger.debug(`frontMatterRule(state=${state},startLine=${startLine},endLine=${endLine},silent=${silent}): state.line → ${state.line}`);
	logger.debug(`frontMatterRule(state=${state},startLine=${startLine},endLine=${endLine},silent=${silent}): line → ${line}`);
	return true;
};

function renderFrontMatter(tokens: Token[], idx: number, options: MarkdownIt.Options, env: unknown): string {
	const meta = tokens[idx].meta as IFrontMatterMeta | undefined;
	if (!meta) {
		return '';
	}

	const currentDocument = (env as { currentDocument?: vscode.Uri } | undefined)?.currentDocument;
	const style = getFrontMatterRenderStyle(currentDocument);

	switch (style) {
		case 'codeBlock':
			return renderAsCodeBlock(meta, options);
		case 'table':
			return renderAsTable(meta);
		case 'hide':
		default:
			return '';
	}
}

function getFrontMatterRenderStyle(resource: vscode.Uri | undefined): FrontMatterRenderStyle {
	const config = vscode.workspace.getConfiguration('markdown', resource ?? null);
	logger.debug(`getFrontMatterRenderStyle(resource=${resource}): config → ${config}`);
	const value = config.get<string>('preview.frontMatter', 'table');
	switch (value) {
		case 'codeBlock':
		case 'table':
		case 'hide':
			return value;
		default:
			logger.debug(`<<< Exiting getFrontMatterRenderStyle(resource=${resource})`);
			return 'table';
	}
}

function renderAsCodeBlock(meta: IFrontMatterMeta, options: MarkdownIt.Options): string {
	let highlighted: string | undefined;
	if (typeof options.highlight === 'function') {
		logger.debug(`>>> Entering renderAsCodeBlock(meta=${meta},options=${options})`);
		try {
			highlighted = options.highlight(meta.content, 'yaml', '') || undefined;
		} catch {
			logger.error(`Exception in renderAsCodeBlock(meta=${meta},options=${options}): (no error binding)`);
			highlighted = undefined;
		}
	}
	if (highlighted?.startsWith('<pre')) {
		return highlighted.replace(/^<pre\b/, `<pre ${frontMatterAttributes()}`) + '\n';
	}
	const body = highlighted ?? escapeHtml(meta.content);
	logger.debug(`renderAsCodeBlock(meta=${meta},options=${options}): body → ${body}`);
	return `<pre class="frontmatter hljs" ${frontMatterAttributes()}><code class="language-yaml">${body}</code></pre>\n`;
}

function renderAsTable(meta: IFrontMatterMeta): string {
	const result = parseEntries(meta);
	if (result.error !== undefined) {
		logger.debug(`>>> Entering renderAsTable(meta=${meta})`);
		return renderError(result.error);
	}
	if (!result.entries.length) {
		return '';
	}
	const rows = result.entries.map(([key, value]) =>
		`<tr><th>${escapeHtml(key)}</th><td>${formatValueHtml(value)}</td></tr>`
	).join('');
	logger.debug(`renderAsTable(meta=${meta}): rows → ${rows}`);
	return `<table class="frontmatter" ${frontMatterAttributes()}><tbody>${rows}</tbody></table>\n`;
}

function renderError(message: string): string {
	logger.debug(`>>> Entering renderError(message=${message})`);
	const label = vscode.l10n.t('Failed to parse frontmatter');
	logger.debug(`renderError(message=${message}): label → ${label}`);
	return `<div class="frontmatter-error" role="alert" ${frontMatterAttributes()}><strong>${escapeHtml(label)}</strong><pre>${escapeHtml(message)}</pre></div>\n`;
}

function frontMatterAttributes(): string {
	logger.debug('>>> Entering frontMatterAttributes()');
	const label = escapeHtml(vscode.l10n.t('Frontmatter'));
	logger.debug(`frontMatterAttributes(): label → ${label}`);
	return `title="${label}" data-vscode-context='${escapeHtml(FRONT_MATTER_CONTEXT)}'`;
}

interface IParseResult {
	readonly entries: readonly [string, unknown][];
	readonly error?: string;
}

function parseEntries(meta: IFrontMatterMeta): IParseResult {
	try {
		const parsed = yaml.parse(meta.content);
		logger.debug(`parseEntries(meta=${meta}): parsed → ${parsed}`);
		if (parsed === null || parsed === undefined) {
			logger.debug(`>>> Entering parseEntries(meta=${meta})`);
			logger.error(`Exception in parseEntries(meta=${meta}): ${(e as Error).message}`, e);
			logger.debug(`<<< Exiting parseEntries(meta=${meta})`);
			return { entries: [] };
		}
		if (typeof parsed !== 'object' || Array.isArray(parsed)) {
			return { entries: [['', parsed]] };
		}
		return { entries: Object.entries(parsed as Record<string, unknown>) };
	} catch (e) {
		return { entries: [], error: e instanceof Error ? e.message : String(e) };
	}
}

function formatValueHtml(value: unknown): string {
	if (value === null || value === undefined) {
		logger.debug(`>>> Entering formatValueHtml(value=${value})`);
		logger.debug(`<<< Exiting formatValueHtml(value=${value})`);
		return '';
	}
	if (Array.isArray(value)) {
		if (!value.length) {
			return '';
		}
		return `<ul>${value.map(v => `<li>${formatValueHtml(v)}</li>`).join('')}</ul>`;
	}
	if (typeof value === 'object') {
		return `<code>${escapeHtml(yaml.stringify(value).trimEnd())}</code>`;
	}
	return escapeHtml(formatScalar(value));
}

function formatScalar(value: unknown): string {
	if (value instanceof Date) {
		logger.debug(`>>> Entering formatScalar(value=${value})`);
	logger.debug(`<<< Exiting formatScalar(value=${value})`);
		return value.toISOString();
	}
	return String(value);
}
