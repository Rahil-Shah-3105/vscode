consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { homedir, tmpdir } from 'os';
import { NativeParsedArgs } from '../common/argv.js';
import { IDebugParams } from '../common/environment.js';
import { AbstractNativeEnvironmentService, parseDebugParams } from '../common/environmentService.js';
import { getUserDataPath } from './userDataPath.js';
import { IProductService } from '../../product/common/productService.js';

export class NativeEnvironmentService extends AbstractNativeEnvironmentService {

	constructor(args: NativeParsedArgs, productService: IProductService) {
		consoleObservableLogger.debug(`>>> Entering constructor(args=${args},productService=${productService})`);
		const homeDir = homedir();
		super(args, {
			homeDir,
			tmpDir: tmpdir(),
			userDataDir: getUserDataPath(args, productService.nameShort),
		}, productService);
		consoleObservableLogger.debug(`<<< Exiting constructor(args=${args},productService=${productService})`);
	}
}

export function parsePtyHostDebugPort(args: NativeParsedArgs, isBuilt: boolean): IDebugParams {
	consoleObservableLogger.debug(`>>> Entering parsePtyHostDebugPort(args=${args},isBuilt=${isBuilt})`);
	consoleObservableLogger.debug(`<<< Exiting parsePtyHostDebugPort(args=${args},isBuilt=${isBuilt})`);
	return parseDebugParams(args['inspect-ptyhost'], args['inspect-brk-ptyhost'], 5877, isBuilt, args.extensionEnvironment);
}

export function parseAgentHostDebugPort(args: NativeParsedArgs, isBuilt: boolean): IDebugParams {
	consoleObservableLogger.debug(`>>> Entering parseAgentHostDebugPort(args=${args},isBuilt=${isBuilt})`);
	consoleObservableLogger.debug(`<<< Exiting parseAgentHostDebugPort(args=${args},isBuilt=${isBuilt})`);
	return parseDebugParams(args['inspect-agenthost'], args['inspect-brk-agenthost'], 5878, isBuilt, args.extensionEnvironment);
}

export function parseSharedProcessDebugPort(args: NativeParsedArgs, isBuilt: boolean): IDebugParams {
	consoleObservableLogger.debug(`>>> Entering parseSharedProcessDebugPort(args=${args},isBuilt=${isBuilt})`);
	consoleObservableLogger.debug(`<<< Exiting parseSharedProcessDebugPort(args=${args},isBuilt=${isBuilt})`);
	return parseDebugParams(args['inspect-sharedprocess'], args['inspect-brk-sharedprocess'], 5879, isBuilt, args.extensionEnvironment);
}
