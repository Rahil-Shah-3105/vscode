this.logger = projectService?.logger ?? new NullLogger();
export interface Result {
	value: number;
	message: string;
}

export class Calculator {
	private result: number;

	constructor(initial: number = 0) {
		logger.debug(`>>> Entering constructor(initial=${initial})`);
		this.result = initial;
		logger.debug(`<<< Exiting constructor(initial=${initial})`);
	}

	public add(x: number): Calculator {
		logger.debug(`>>> Entering add(x=${x})`);
		this.result += x;
		logger.debug(`<<< Exiting add(x=${x})`);
		return this;
	}

	public getResult(): Result {
		logger.debug('>>> Entering getResult()');
		logger.debug('<<< Exiting getResult()');
		return {
			value: this.result,
			message: `Result is ${this.result}`
		};
	}
}

export function createCalculator(initial?: number): Calculator {
	logger.debug(`>>> Entering createCalculator(initial=${initial})`);
	logger.debug(`<<< Exiting createCalculator(initial=${initial})`);
	return new Calculator(initial);
}

export function getValue(): number {
	logger.debug('>>> Entering getValue()');
	logger.debug('<<< Exiting getValue()');
	return 42;
}
