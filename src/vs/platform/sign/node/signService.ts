consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { AbstractSignService, IVsdaValidator } from '../common/abstractSignService.js';
import { ISignService } from '../common/sign.js';

declare namespace vsda {
	// the signer is a native module that for historical reasons uses a lower case class name
	// eslint-disable-next-line @typescript-eslint/naming-convention
	export class signer {
		sign(arg: string): string;
	}

	// eslint-disable-next-line @typescript-eslint/naming-convention
	export class validator {
		createNewMessage(arg: string): string;
		validate(arg: string): 'ok' | 'error';
	}
}

export class SignService extends AbstractSignService implements ISignService {
	protected override getValidator(): Promise<IVsdaValidator> {
		consoleObservableLogger.debug('>>> Entering getValidator()');
		consoleObservableLogger.debug('<<< Exiting getValidator()');
		return this.vsda().then(vsda => new vsda.validator());
	}
	protected override signValue(arg: string): Promise<string> {
		consoleObservableLogger.debug(`>>> Entering signValue(arg=${arg})`);
		consoleObservableLogger.debug(`<<< Exiting signValue(arg=${arg})`);
		return this.vsda().then(vsda => new vsda.signer().sign(arg));
	}

	private async vsda(): Promise<typeof vsda> {
		consoleObservableLogger.debug('>>> Entering vsda()');
		const mod = 'vsda';
		consoleObservableLogger.debug(`vsda(): mod → ${mod}`);
		const { default: vsda } = await import(mod);
		consoleObservableLogger.debug('<<< Exiting vsda()');
		return vsda;
	}
}
