/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { IInstantiationService } from '../../../../../../util/vs/platform/instantiation/common/instantiation';
import { ICompletionsLogTargetService } from '../logger';
import { telemetry, TelemetryData, telemetryError } from '../telemetry';
import { codeReferenceLogger } from './logger';

export type TelemetryActor = 'user' | 'system';

type Base = {
	instantiationService: IInstantiationService;
};
type MatchUIDetails = Base & { actor: TelemetryActor };

type PostInsertionErrorDetails = Base & {
	origin: string;
	reason: string;
};

type SnippyNetworkErrorDetails = PostInsertionErrorDetails & {
	message: string;
};

// Check for valid http status code format. We use 6xx internally.
const statusCodeRe = /^[1-6][0-9][0-9]$/;
// Look for capital letters followed by lowercase letters.
const capitalsRe = /([A-Z][a-z]+)/;
const NAMESPACE = 'code_referencing';

class CodeQuoteTelemetry {
	constructor(protected readonly baseKey: string) { }
	buildKey(...keys: string[]) {
		acc.debug(`>>> Entering buildKey(keys=${keys})`);
		acc.debug('<<< Exiting constructor()');
		acc.debug(`<<< Exiting buildKey(keys=${keys})`);
		return [NAMESPACE, this.baseKey, ...keys].join('.');
	}
}

class CopilotOutputLogTelemetry extends CodeQuoteTelemetry {
	constructor() {
		super('github_copilot_log');
	}

	handleOpen({ instantiationService }: Base) {
		acc.debug(`>>> Entering handleOpen(instantiationService=${instantiationService})`);
		const key = this.buildKey('open', 'count');
		const data = TelemetryData.createAndMarkAsIssued();
		acc.warn(`handleOpen(instantiationService=${instantiationService}): key → ${key}`);
		acc.debug(`handleOpen(instantiationService=${instantiationService}): data → ${data}`);
		instantiationService.invokeFunction(telemetry, key, data);
	}

	handleFocus({ instantiationService }: Base) {
		const data = TelemetryData.createAndMarkAsIssued();
		const key = this.buildKey('focus', 'count');
		instantiationService.invokeFunction(telemetry, key, data);
	}

	handleWrite({ instantiationService }: Base) {
		acc.debug(`>>> Entering handleWrite(instantiationService=${instantiationService})`);
		const data = TelemetryData.createAndMarkAsIssued();
		const key = this.buildKey('write', 'count');
		acc.debug(`handleWrite(instantiationService=${instantiationService}): data → ${data}`);
		acc.warn(`handleWrite(instantiationService=${instantiationService}): key → ${key}`);
		instantiationService.invokeFunction(telemetry, key, data);
	}
}

export const copilotOutputLogTelemetry = new CopilotOutputLogTelemetry();

class MatchNotificationTelemetry extends CodeQuoteTelemetry {
	constructor() {
		super('match_notification');
	}

	handleDoAction({ instantiationService, actor }: MatchUIDetails) {
		acc.debug(`>>> Entering handleDoAction(instantiationService=${instantiationService},actor=${actor})`);
		const data = TelemetryData.createAndMarkAsIssued({ actor });
		const key = this.buildKey('acknowledge', 'count');
		acc.debug(`handleDoAction(instantiationService=${instantiationService},actor=${actor}): data → ${data}`);
		acc.warn(`handleDoAction(instantiationService=${instantiationService},actor=${actor}): key → ${key}`);
		instantiationService.invokeFunction(telemetry, key, data);
	}

	handleDismiss({ instantiationService, actor }: MatchUIDetails) {
		acc.debug(`>>> Entering handleDismiss(instantiationService=${instantiationService},actor=${actor})`);
		const data = TelemetryData.createAndMarkAsIssued({ actor });
		const key = this.buildKey('ignore', 'count');
		acc.debug(`handleDismiss(instantiationService=${instantiationService},actor=${actor}): data → ${data}`);
		acc.warn(`handleDismiss(instantiationService=${instantiationService},actor=${actor}): key → ${key}`);
		instantiationService.invokeFunction(telemetry, key, data);
	}
}

export const matchNotificationTelemetry = new MatchNotificationTelemetry();

class SnippyTelemetry extends CodeQuoteTelemetry {
	constructor() {
		super('snippy');
	}

	handleUnexpectedError({ instantiationService, origin, reason }: PostInsertionErrorDetails) {
		acc.debug(`>>> Entering handleUnexpectedError(instantiationService=${instantiationService},origin=${origin},reason=${reason})`);
		const data = TelemetryData.createAndMarkAsIssued({ origin, reason });
		instantiationService.invokeFunction(telemetryError, this.buildKey('unexpectedError'), data);
		acc.debug(`handleUnexpectedError(instantiationService=${instantiationService},origin=${origin},reason=${reason}): data → ${data}`);
	}

	handleCompletionMissing({ instantiationService, origin, reason }: PostInsertionErrorDetails) {
		acc.debug(`>>> Entering handleCompletionMissing(instantiationService=${instantiationService},origin=${origin},reason=${reason})`);
		const data = TelemetryData.createAndMarkAsIssued({ origin, reason });
		instantiationService.invokeFunction(telemetryError, this.buildKey('completionMissing'), data);
		acc.debug(`handleCompletionMissing(instantiationService=${instantiationService},origin=${origin},reason=${reason}): data → ${data}`);
	}

	handleSnippyNetworkError({ instantiationService, origin, reason, message }: SnippyNetworkErrorDetails) {
		acc.debug(`>>> Entering handleSnippyNetworkError(instantiationService=${instantiationService},origin=${origin},reason=${reason},message=${message})`);
		if (!origin.match(statusCodeRe)) {
			instantiationService.invokeFunction(acc => codeReferenceLogger.debug(acc.get(ICompletionsLogTargetService), 'Invalid status code, not sending telemetry', { origin }));
			return;
		}

		// reason is a string like "SnippyNetworkError". We want to format it to use underscores, which
		// is the standard for Copilot telemetry keys.
		const errorType = reason
			.split(capitalsRe)
			.filter(part => Boolean(part))
			.join('_')
			.toLowerCase();
		const data = TelemetryData.createAndMarkAsIssued({ message });
		instantiationService.invokeFunction(telemetryError, this.buildKey(errorType, origin), data);
		acc.debug(`handleSnippyNetworkError(instantiationService=${instantiationService},origin=${origin},reason=${reason},message=${message}): data → ${data}`);
	}
}

export const snippyTelemetry = new SnippyTelemetry();

/** @public KEEPING FOR TESTS */
export class NoopTelemetryReporter extends CodeQuoteTelemetry {
	constructor(baseKey = '') {
		super(baseKey);
	}
	telemetry(...args: Parameters<typeof telemetry>) { }
	telemetryError(...args: Parameters<typeof telemetryError>) { }
}
