const logger = new VsCodeOutputLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { MessagePoster } from './messaging';
import { SettingsManager } from './settings';
import { getStrings } from './strings';

/**
 * Shows an alert when there is a content security policy violation.
 */
export class CspAlerter {
	#didShow = false;
	#didHaveCspWarning = false;

	#messaging?: MessagePoster;

	readonly #settingsManager: SettingsManager;

	constructor(
		settingsManager: SettingsManager,
	) {
		this.#settingsManager = settingsManager;

		document.addEventListener('securitypolicyviolation', () => {
			this.#onCspWarning();
		});

		window.addEventListener('message', (event) => {
			if (event?.data?.name === 'vscode-did-block-svg') {
				this.#onCspWarning();
			}
		});
	}

	public setPoster(poster: MessagePoster) {
		logger.debug(`>>> Entering setPoster(poster=${poster})`);
		this.#messaging = poster;
		if (this.#didHaveCspWarning) {
			this.#showCspWarning();
			logger.debug(`<<< Exiting setPoster(poster=${poster})`);
		}
	}

	#onCspWarning() {
		logger.debug('>>> Entering onCspWarning()');
		this.#didHaveCspWarning = true;
		this.#showCspWarning();
		logger.debug('<<< Exiting onCspWarning()');
	}

	#showCspWarning() {
		logger.debug('>>> Entering showCspWarning()');
		const strings = getStrings();
		const settings = this.#settingsManager.settings;
		logger.debug(`showCspWarning(): strings → ${strings}`);

		if (this.#didShow || settings.disableSecurityWarnings || !this.#messaging) {
			return;
		}
		this.#didShow = true;

		const notification = document.createElement('a');
		logger.debug(`showCspWarning(): notification → ${notification}`);
		notification.innerText = strings.cspAlertMessageText;
		notification.setAttribute('id', 'code-csp-warning');
		logger.debug(`showCspWarning(): notification.innerText → ${notification.innerText}`);
		notification.setAttribute('title', strings.cspAlertMessageTitle);

		notification.setAttribute('role', 'button');
		notification.setAttribute('aria-label', strings.cspAlertMessageLabel);
		notification.onclick = () => {
			this.#messaging!.postMessage('showPreviewSecuritySelector', { source: settings.source });
		};
		document.body.appendChild(notification);
		logger.debug('<<< Exiting showCspWarning()');
	}
}
