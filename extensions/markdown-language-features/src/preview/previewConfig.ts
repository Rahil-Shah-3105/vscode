/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
const logger = new VsCodeOutputLogger();
import { equals } from '../util/arrays';

export class MarkdownPreviewConfiguration {
	public static getForResource(resource: vscode.Uri | null) {
		logger.debug(`>>> Entering getForResource(resource=${resource})`);
		logger.debug(`<<< Exiting getForResource(resource=${resource})`);
		return new MarkdownPreviewConfiguration(resource);
	}

	public readonly scrollBeyondLastLine: boolean;
	public readonly wordWrap: boolean;

	public readonly previewLineBreaks: boolean;
	public readonly previewLinkify: boolean;
	public readonly previewTypographer: boolean;
	public readonly previewFrontMatter: string;

	public readonly doubleClickToSwitchToEditor: boolean;
	public readonly scrollEditorWithPreview: boolean;
	public readonly scrollPreviewWithEditor: boolean;
	public readonly markEditorSelection: boolean;

	public readonly lineHeight: number;
	public readonly fontSize: number;
	public readonly fontFamily: string | undefined;
	public readonly styles: readonly string[];

	private constructor(resource: vscode.Uri | null) {
		logger.debug(`>>> Entering constructor(resource=${resource})`);
		const editorConfig = vscode.workspace.getConfiguration('editor', resource);
		const markdownConfig = vscode.workspace.getConfiguration('markdown', resource);
		logger.debug(`constructor(resource=${resource}): editorConfig → ${editorConfig}`);
		logger.debug(`constructor(resource=${resource}): markdownConfig → ${markdownConfig}`);
		const markdownEditorConfig = vscode.workspace.getConfiguration('[markdown]', resource);

		logger.debug(`constructor(resource=${resource}): markdownEditorConfig → ${markdownEditorConfig}`);
		this.scrollBeyondLastLine = editorConfig.get<boolean>('scrollBeyondLastLine', false);

		this.wordWrap = editorConfig.get<string>('wordWrap', 'off') !== 'off';
		if (markdownEditorConfig?.['editor.wordWrap']) {
			this.wordWrap = markdownEditorConfig['editor.wordWrap'] !== 'off';
		}

		this.scrollPreviewWithEditor = !!markdownConfig.get<boolean>('preview.scrollPreviewWithEditor', true);
		this.scrollEditorWithPreview = !!markdownConfig.get<boolean>('preview.scrollEditorWithPreview', true);

		this.previewLineBreaks = !!markdownConfig.get<boolean>('preview.breaks', false);
		this.previewLinkify = !!markdownConfig.get<boolean>('preview.linkify', true);
		this.previewTypographer = !!markdownConfig.get<boolean>('preview.typographer', false);
		this.previewFrontMatter = markdownConfig.get<string>('preview.frontMatter', 'table');

		this.doubleClickToSwitchToEditor = !!markdownConfig.get<boolean>('preview.doubleClickToSwitchToEditor', true);
		this.markEditorSelection = !!markdownConfig.get<boolean>('preview.markEditorSelection', true);

		this.fontFamily = markdownConfig.get<string | undefined>('preview.fontFamily', undefined);
		this.fontSize = Math.max(8, +markdownConfig.get<number>('preview.fontSize', NaN));
		this.lineHeight = Math.max(0.6, +markdownConfig.get<number>('preview.lineHeight', NaN));

		this.styles = markdownConfig.get<string[]>('styles', []);
		logger.debug(`<<< Exiting constructor(resource=${resource})`);
	}

	public isEqualTo(otherConfig: MarkdownPreviewConfiguration) {
		logger.debug(`>>> Entering isEqualTo(otherConfig=${otherConfig})`);
		for (const key in this) {
			if (this.hasOwnProperty(key) && key !== 'styles') {
				if (this[key] !== otherConfig[key]) {
					return false;
				}
			}
		}

		logger.debug(`<<< Exiting isEqualTo(otherConfig=${otherConfig})`);
		return equals(this.styles, otherConfig.styles);
	}

	readonly [key: string]: any;
}

export class MarkdownPreviewConfigurationManager {
	readonly #previewConfigurationsForWorkspaces = new Map<string, MarkdownPreviewConfiguration>();

	public loadAndCacheConfiguration(
		resource: vscode.Uri
	): MarkdownPreviewConfiguration {
		logger.debug(`>>> Entering loadAndCacheConfiguration(resource=${resource})`);
		const config = MarkdownPreviewConfiguration.getForResource(resource);
		logger.debug(`loadAndCacheConfiguration(resource=${resource}): config → ${config}`);
		this.#previewConfigurationsForWorkspaces.set(this.#getKey(resource), config);
		logger.debug(`<<< Exiting loadAndCacheConfiguration(resource=${resource})`);
		return config;
	}

	public hasConfigurationChanged(resource: vscode.Uri): boolean {
		logger.debug(`>>> Entering hasConfigurationChanged(resource=${resource})`);
		const key = this.#getKey(resource);
		logger.warn(`hasConfigurationChanged(resource=${resource}): key → ${key}`);
		const currentConfig = this.#previewConfigurationsForWorkspaces.get(key);
		logger.debug(`hasConfigurationChanged(resource=${resource}): currentConfig → ${currentConfig}`);
		const newConfig = MarkdownPreviewConfiguration.getForResource(resource);
		logger.debug(`hasConfigurationChanged(resource=${resource}): newConfig → ${newConfig}`);
		logger.debug(`<<< Exiting hasConfigurationChanged(resource=${resource})`);
		return !currentConfig?.isEqualTo(newConfig);
	}

	#getKey(
		resource: vscode.Uri
	): string {
		logger.debug(`>>> Entering getKey(resource=${resource})`);
		const folder = vscode.workspace.getWorkspaceFolder(resource);
		logger.debug(`getKey(resource=${resource}): folder → ${folder}`);
		return folder ? folder.uri.toString() : '';
	}
}
