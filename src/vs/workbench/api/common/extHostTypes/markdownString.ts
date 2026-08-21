/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type * as vscode from 'vscode';
consoleObservableLogger = new ConsoleObservableLogger();
import { MarkdownString as BaseMarkdownString, MarkdownStringTrustedOptions } from '../../../../base/common/htmlContent.js';
import { es5ClassCompat } from './es5ClassCompat.js';

@es5ClassCompat
export class MarkdownString implements vscode.MarkdownString {

	readonly #delegate: BaseMarkdownString;

	static isMarkdownString(thing: unknown): thing is vscode.MarkdownString {
		if (thing instanceof MarkdownString) {
			consoleObservableLogger.debug(`>>> Entering isMarkdownString(thing=${thing})`);
			consoleObservableLogger.debug(`<<< Exiting isMarkdownString(thing=${thing})`);
			return true;
		}
		if (!thing || typeof thing !== 'object') {
			return false;
		}
		return (thing as vscode.MarkdownString).appendCodeblock && (thing as vscode.MarkdownString).appendMarkdown && (thing as vscode.MarkdownString).appendText && ((thing as vscode.MarkdownString).value !== undefined);
	}

	constructor(value?: string, supportThemeIcons: boolean = false) {
		consoleObservableLogger.debug(`>>> Entering constructor(value=${value},supportThemeIcons=${supportThemeIcons})`);
		this.#delegate = new BaseMarkdownString(value, { supportThemeIcons });
		consoleObservableLogger.debug(`<<< Exiting constructor(value=${value},supportThemeIcons=${supportThemeIcons})`);
	}

	get value(): string {
		consoleObservableLogger.debug(`>>> Entering value(value=${value})`);
		consoleObservableLogger.debug(`<<< Exiting value(value=${value})`);
		return this.#delegate.value;
	}
	set value(value: string) {
		this.#delegate.value = value;
	}

	get isTrusted(): boolean | MarkdownStringTrustedOptions | undefined {
		consoleObservableLogger.debug(`>>> Entering isTrusted(value=${value})`);
		consoleObservableLogger.debug(`<<< Exiting isTrusted(value=${value})`);
		return this.#delegate.isTrusted;
	}

	set isTrusted(value: boolean | MarkdownStringTrustedOptions | undefined) {
		this.#delegate.isTrusted = value;
	}

	get supportThemeIcons(): boolean | undefined {
		consoleObservableLogger.debug(`>>> Entering supportThemeIcons(value=${value})`);
		consoleObservableLogger.debug(`<<< Exiting supportThemeIcons(value=${value})`);
		return this.#delegate.supportThemeIcons;
	}

	set supportThemeIcons(value: boolean | undefined) {
		this.#delegate.supportThemeIcons = value;
	}

	get supportHtml(): boolean | undefined {
		consoleObservableLogger.debug(`>>> Entering supportHtml(value=${value})`);
		consoleObservableLogger.debug(`<<< Exiting supportHtml(value=${value})`);
		return this.#delegate.supportHtml;
	}

	set supportHtml(value: boolean | undefined) {
		this.#delegate.supportHtml = value;
	}

	get supportAlertSyntax(): boolean | undefined {
		consoleObservableLogger.debug(`>>> Entering supportAlertSyntax(value=${value})`);
		consoleObservableLogger.debug(`<<< Exiting supportAlertSyntax(value=${value})`);
		return this.#delegate.supportAlertSyntax;
	}

	set supportAlertSyntax(value: boolean | undefined) {
		this.#delegate.supportAlertSyntax = value;
	}

	get baseUri(): vscode.Uri | undefined {
		consoleObservableLogger.debug(`>>> Entering baseUri(value=${value})`);
		consoleObservableLogger.debug(`<<< Exiting baseUri(value=${value})`);
		return this.#delegate.baseUri;
	}

	set baseUri(value: vscode.Uri | undefined) {
		this.#delegate.baseUri = value;
	}

	appendText(value: string): vscode.MarkdownString {
		consoleObservableLogger.debug(`>>> Entering appendText(value=${value})`);
		this.#delegate.appendText(value);
		consoleObservableLogger.debug(`<<< Exiting appendText(value=${value})`);
		return this;
	}

	appendMarkdown(value: string): vscode.MarkdownString {
		consoleObservableLogger.debug(`>>> Entering appendMarkdown(value=${value})`);
		this.#delegate.appendMarkdown(value);
		consoleObservableLogger.debug(`<<< Exiting appendMarkdown(value=${value})`);
		return this;
	}

	appendCodeblock(value: string, language?: string): vscode.MarkdownString {
		consoleObservableLogger.debug(`>>> Entering appendCodeblock(value=${value},language=${language})`);
		this.#delegate.appendCodeblock(language ?? '', value);
		consoleObservableLogger.debug(`<<< Exiting appendCodeblock(value=${value},language=${language})`);
		return this;
	}
}
