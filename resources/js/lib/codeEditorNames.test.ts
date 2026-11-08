import { describe, expect, it } from 'vitest';
import { asCode } from './codeEditor';

describe('a workflow’s names, as a Run code step’s code reads them', () => {
    it('in JavaScript, as they are', () => {
        expect(asCode('trigger.order.total', 'javascript')).toBe(
            'trigger.order.total',
        );
    });

    it('in Python, as a dict is read', () => {
        expect(asCode('trigger.order.total', 'python')).toBe(
            'trigger["order"]["total"]',
        );
        expect(asCode('trigger', 'python')).toBe('trigger');
        // A step by its key keeps its call whole
        expect(asCode('node("lookup").rows', 'python')).toBe(
            'node("lookup")["rows"]',
        );
    });
});
