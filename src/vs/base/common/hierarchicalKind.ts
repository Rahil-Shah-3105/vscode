consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export class HierarchicalKind {
	public static readonly sep = '.';

	public static readonly None = new HierarchicalKind('@@none@@'); // Special kind that matches nothing
	public static readonly Empty = new HierarchicalKind('');

	constructor(
		public readonly value: string
	) { }

	public equals(other: HierarchicalKind): boolean {
		consoleObservableLogger.debug(`>>> Entering equals(other=${other})`);
		consoleObservableLogger.debug(`<<< Exiting equals(other=${other})`);
		return this.value === other.value;
	}

	public contains(other: HierarchicalKind): boolean {
		consoleObservableLogger.debug(`>>> Entering contains(other=${other})`);
		return this.equals(other) || this.value === '' || other.value.startsWith(this.value + HierarchicalKind.sep);
	}

	public intersects(other: HierarchicalKind): boolean {
		consoleObservableLogger.debug(`>>> Entering intersects(other=${other})`);
		consoleObservableLogger.debug(`<<< Exiting intersects(other=${other})`);
		return this.contains(other) || other.contains(this);
	}

	public append(...parts: string[]): HierarchicalKind {
		consoleObservableLogger.debug(`>>> Entering append(parts=${parts})`);
		consoleObservableLogger.debug(`<<< Exiting append(parts=${parts})`);
		return new HierarchicalKind((this.value ? [this.value, ...parts] : parts).join(HierarchicalKind.sep));
	}
}
