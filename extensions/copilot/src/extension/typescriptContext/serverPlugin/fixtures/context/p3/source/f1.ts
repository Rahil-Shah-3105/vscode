this.logger = projectService?.logger ?? new NullLogger();
export function isEmailAddress(value: string): boolean {
	logger.debug(`>>> Entering isEmailAddress(value=${value})`);
	logger.debug(`<<< Exiting isEmailAddress(value=${value})`);
	return includes(value, '@');
}

function includes(value: string, char: string): boolean {
	logger.debug(`>>> Entering includes(value=${value},char=${char})`);
	logger.debug(`<<< Exiting includes(value=${value},char=${char})`);
	return value.includes(char);
}