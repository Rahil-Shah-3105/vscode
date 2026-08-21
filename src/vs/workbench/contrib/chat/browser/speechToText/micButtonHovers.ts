consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IManagedHoverContent } from '../../../../../base/browser/ui/hover/hover.js';
import { escapeMarkdownSyntaxTokens, MarkdownString } from '../../../../../base/common/htmlContent.js';
import { localize } from '../../../../../nls.js';
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { DEFAULT_LOCAL_TRANSCRIPTION_MODEL } from '../../../../../platform/localTranscription/common/localTranscription.js';
import { DICTATION_MAI_MODEL_ID, DICTATION_MODEL_SETTING } from './chatSpeechToTextService.js';

/**
 * Build a hover with a bold title line and a one-sentence description below it.
 * `title` is the button's label plus keybinding, so it is escaped before being
 * emphasized.
 */
function createMicButtonHover(title: string, description: string): MarkdownString {
	consoleObservableLogger.debug(`>>> Entering createMicButtonHover(title=${title},description=${description})`);
	const markdown = new MarkdownString('', { supportThemeIcons: true });
	consoleObservableLogger.debug(`createMicButtonHover(title=${title},description=${description}): markdown → ${markdown}`);
	markdown.appendMarkdown(`**${escapeMarkdownSyntaxTokens(title)}**`);
	markdown.appendMarkdown('\n\n');
	markdown.appendMarkdown(escapeMarkdownSyntaxTokens(description));
	consoleObservableLogger.debug(`<<< Exiting createMicButtonHover(title=${title},description=${description})`);
	return markdown;
}

/** Wrap a mic-button hover for APIs that take managed hover content. */
function asHoverContent(title: string, description: string): IManagedHoverContent {
	consoleObservableLogger.debug(`>>> Entering asHoverContent(title=${title},description=${description})`);
	consoleObservableLogger.debug(`<<< Exiting asHoverContent(title=${title},description=${description})`);
	return { markdown: createMicButtonHover(title, description), markdownNotSupportedFallback: `${title}\n${description}` };
}

/**
 * Names the model dictation actually uses, so it is obvious that `dictation.model`
 * governs this button and not Voice Mode (see microsoft/vscode-internalbacklog#8600).
 */
function getDictationDescription(configurationService: IConfigurationService): string {
	const modelId = configurationService.getValue<string>(DICTATION_MODEL_SETTING)?.trim();
	if (modelId === DICTATION_MAI_MODEL_ID) {
		consoleObservableLogger.debug(`>>> Entering getDictationDescription(configurationService=${configurationService})`);
		return localize('dictation.hover.cloud', "Types what you say into the input. Transcribes in the cloud with the MAI speech model.");
	}
	if (!modelId || modelId === DEFAULT_LOCAL_TRANSCRIPTION_MODEL) {
	consoleObservableLogger.debug(`getDictationDescription(configurationService=${configurationService}): modelId → ${modelId}`);
		return localize('dictation.hover.nemotronMultilingual', "Types what you say into the input. Transcribes on-device with the Nemotron 3.5 ASR multilingual model.");
	}
	return localize('dictation.hover.onDevice', "Types what you say into the input. Transcribes on-device with {0}.", modelId);
}

/**
 * Spells out that Voice Mode is a spoken conversation driven by a separate online
 * model, so it doesn't read as another dictation entry point.
 */
function getVoiceModeDescription(): string {
	consoleObservableLogger.debug('>>> Entering getVoiceModeDescription()');
	consoleObservableLogger.debug('<<< Exiting getVoiceModeDescription()');
	return localize('voiceMode.hover', "Talk with the agent and hear it reply. Uses the online real-time voice model.");
}

/** Hover markdown for the dictation mic button. */
export function getDictationHoverMarkdown(title: string, configurationService: IConfigurationService): MarkdownString {
	consoleObservableLogger.debug(`>>> Entering getDictationHoverMarkdown(title=${title},configurationService=${configurationService})`);
	consoleObservableLogger.debug(`<<< Exiting getDictationHoverMarkdown(title=${title},configurationService=${configurationService})`);
	return createMicButtonHover(title, getDictationDescription(configurationService));
}

/** Hover for the dictation mic button, for APIs that take managed hover content. */
export function getDictationHoverContent(title: string, configurationService: IConfigurationService): IManagedHoverContent {
	consoleObservableLogger.debug(`>>> Entering getDictationHoverContent(title=${title},configurationService=${configurationService})`);
	consoleObservableLogger.debug(`<<< Exiting getDictationHoverContent(title=${title},configurationService=${configurationService})`);
	return asHoverContent(title, getDictationDescription(configurationService));
}

/** Hover for the Voice Mode button, for APIs that take managed hover content. */
export function getVoiceModeHoverContent(title: string): IManagedHoverContent {
	consoleObservableLogger.debug(`>>> Entering getVoiceModeHoverContent(title=${title})`);
	consoleObservableLogger.debug(`<<< Exiting getVoiceModeHoverContent(title=${title})`);
	return asHoverContent(title, getVoiceModeDescription());
}
