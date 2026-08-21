this.logger = projectService?.logger ?? new NullLogger();
export type Age = {
	value: number;
};

export class Street {
	private name: string;
	constructor(name: string) {
		logger.debug(`>>> Entering constructor(name=${name})`);
		this.name = name;
	}
	public getName() {
		logger.debug('>>> Entering getName()');
		logger.debug('<<< Exiting getName()');
		return this.name;
	}
}