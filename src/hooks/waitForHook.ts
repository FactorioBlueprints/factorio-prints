import {waitFor as waitForDom} from "@testing-library/react";

// renderHook mounts no DOM, so the MutationObserver that wakes Testing Library's waitFor never fires and only its
// poll rechecks the hook. Poll every millisecond instead of every 50, with the timeout unchanged.
export const waitFor: typeof waitForDom = (callback, options) =>
	waitForDom(
		callback,
		{
			interval: 1,
			...options,
		},
	);
