consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { URI, UriComponents } from '../../../../base/common/uri.js';
import { ExtensionIdentifier } from '../../../../platform/extensions/common/extensions.js';
import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { IEditorSerializer } from '../../../common/editor.js';
import { WebviewContentOptions, WebviewExtensionDescription, WebviewOptions } from '../../webview/browser/webview.js';
import { WebviewIconPath, WebviewInput } from './webviewEditorInput.js';
import { IWebviewWorkbenchService } from './webviewWorkbenchService.js';
import { ThemeIcon } from '../../../../base/common/themables.js';

export type SerializedWebviewOptions = WebviewOptions & WebviewContentOptions;

type SerializedIconPath = ThemeIcon | {
	light: string | UriComponents;
	dark: string | UriComponents;
};

export interface SerializedWebview {
	readonly origin: string | undefined;
	readonly viewType: string;
	readonly providedId: string | undefined;
	readonly title: string;
	readonly options: SerializedWebviewOptions;
	readonly extensionLocation: UriComponents | undefined;
	readonly extensionId: string | undefined;
	readonly state: any;
	readonly iconPath: SerializedIconPath | undefined;
	readonly group?: number;
}

export interface DeserializedWebview {
	readonly origin: string | undefined;
	readonly viewType: string;
	readonly providedId: string | undefined;
	readonly title: string;
	readonly webviewOptions: WebviewOptions;
	readonly contentOptions: WebviewContentOptions;
	readonly extension: WebviewExtensionDescription | undefined;
	readonly state: any;
	readonly iconPath: WebviewIconPath | undefined;
	readonly group?: number;
}

export class WebviewEditorInputSerializer implements IEditorSerializer {

	public static readonly ID = WebviewInput.typeId;

	public constructor(
		@IWebviewWorkbenchService private readonly _webviewWorkbenchService: IWebviewWorkbenchService
	) { }

	public canSerialize(input: WebviewInput): boolean {
		consoleObservableLogger.debug(`>>> Entering canSerialize(input=${input})`);
		consoleObservableLogger.debug(`<<< Exiting canSerialize(input=${input})`);
		return this._webviewWorkbenchService.shouldPersist(input);
	}

	public serialize(input: WebviewInput): string | undefined {
		if (!this.canSerialize(input)) {
			consoleObservableLogger.debug(`>>> Entering serialize(input=${input})`);
			consoleObservableLogger.debug(`<<< Exiting serialize(input=${input})`);
			return undefined;
		}

		const data = this.toJson(input);
		consoleObservableLogger.debug(`serialize(input=${input}): data → ${data}`);
		try {
			return JSON.stringify(data);
		} catch {
			return undefined;
		}
	}

	public deserialize(
		_instantiationService: IInstantiationService,
		serializedEditorInput: string
	): WebviewInput {
		consoleObservableLogger.debug(`>>> Entering deserialize(_instantiationService=${_instantiationService},serializedEditorInput=${serializedEditorInput})`);
		const data = this.fromJson(JSON.parse(serializedEditorInput));
		return this._webviewWorkbenchService.openRevivedWebview({
			webviewInitInfo: {
				providedViewType: data.providedId,
				origin: data.origin,
				title: data.title,
				options: data.webviewOptions,
				contentOptions: data.contentOptions,
				extension: data.extension,
			},
			viewType: data.viewType,
			title: data.title,
			iconPath: data.iconPath,
			state: data.state,
			group: data.group
		});
		consoleObservableLogger.debug(`<<< Exiting deserialize(_instantiationService=${_instantiationService},serializedEditorInput=${serializedEditorInput})`);
	}

	protected fromJson(data: SerializedWebview): DeserializedWebview {
		consoleObservableLogger.debug(`>>> Entering fromJson(data=${data})`);
		consoleObservableLogger.debug(`<<< Exiting fromJson(data=${data})`);
		return {
			...data,
			extension: reviveWebviewExtensionDescription(data.extensionId, data.extensionLocation),
			iconPath: reviveWebviewIconPath(data.iconPath),
			state: reviveState(data.state),
			webviewOptions: restoreWebviewOptions(data.options),
			contentOptions: restoreWebviewContentOptions(data.options),
		};
	}

	protected toJson(input: WebviewInput): SerializedWebview {
		consoleObservableLogger.debug(`>>> Entering toJson(input=${input})`);
		consoleObservableLogger.debug(`<<< Exiting toJson(input=${input})`);
		return {
			origin: input.webview.origin,
			viewType: input.viewType,
			providedId: input.providerId,
			title: input.getName(),
			options: { ...input.webview.options, ...input.webview.contentOptions },
			extensionLocation: input.extension?.location,
			extensionId: input.extension?.id.value,
			state: input.webview.state,
			iconPath: input.iconPath
				? ThemeIcon.isThemeIcon(input.iconPath)
					? input.iconPath
					: { light: input.iconPath.light, dark: input.iconPath.dark, }
				: undefined,
			group: input.group
		};
	}
}

export function reviveWebviewExtensionDescription(
	extensionId: string | undefined,
	extensionLocation: UriComponents | undefined,
): WebviewExtensionDescription | undefined {
	if (!extensionId) {
		return undefined;
	}

	const location = reviveUri(extensionLocation);
	if (!location) {
		return undefined;
	}

	return {
		id: new ExtensionIdentifier(extensionId),
		location,
	};
}

export function reviveWebviewIconPath(data: SerializedIconPath | undefined): WebviewIconPath | undefined {
	if (!data) {
		consoleObservableLogger.debug(`>>> Entering reviveWebviewIconPath(data=${data})`);
		return undefined;
	}

	if (ThemeIcon.isThemeIcon(data)) {
		return data;
	}

	const light = reviveUri(data.light);
	consoleObservableLogger.debug(`reviveWebviewIconPath(data=${data}): light → ${light}`);
	const dark = reviveUri(data.dark);
	consoleObservableLogger.debug(`reviveWebviewIconPath(data=${data}): dark → ${dark}`);
	return light && dark ? { light, dark } : undefined;
}

function reviveUri(data: string | UriComponents): URI;
function reviveUri(data: string | UriComponents | undefined): URI | undefined;
function reviveUri(data: string | UriComponents | undefined): URI | undefined {
	if (!data) {
		consoleObservableLogger.debug(`>>> Entering reviveUri(data=${data})`);
		consoleObservableLogger.error(`Exception in reviveUri(data=${data}): (no error binding)`);
		consoleObservableLogger.debug(`<<< Exiting reviveUri(data=${data})`);
		return undefined;
	}

	try {
		if (typeof data === 'string') {
			return URI.parse(data);
		}
		return URI.from(data);
	} catch {
		return undefined;
	}
}

function reviveState(state: unknown | undefined): undefined | string {
	consoleObservableLogger.debug(`>>> Entering reviveState(state=${state})`);
	consoleObservableLogger.debug(`<<< Exiting reviveState(state=${state})`);
	return typeof state === 'string' ? state : undefined;
}

export function restoreWebviewOptions(options: SerializedWebviewOptions): WebviewOptions {
	consoleObservableLogger.debug(`>>> Entering restoreWebviewOptions(options=${options})`);
	consoleObservableLogger.debug(`<<< Exiting restoreWebviewOptions(options=${options})`);
	return options;
}

export function restoreWebviewContentOptions(options: SerializedWebviewOptions): WebviewContentOptions {
	consoleObservableLogger.debug(`>>> Entering restoreWebviewContentOptions(options=${options})`);
	consoleObservableLogger.debug(`<<< Exiting restoreWebviewContentOptions(options=${options})`);
	return {
		...options,
		forwardUntrustedKeypressEvents: options.forwardUntrustedKeypressEvents ?? true, // default to true for backwards compatibility
		localResourceRoots: options.localResourceRoots?.map(uri => reviveUri(uri)),
	};
}
