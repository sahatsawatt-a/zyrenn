import { describe, expect, it } from 'vitest';
import {
    designBlock,
    modelBlock,
    readModelFence,
    writeModelFence,
} from './model';

describe('the ```model fence', () => {
    it('reads the file, its name and its colour', () => {
        expect(
            readModelFence(
                'file: /drive/files/abc123\nname: Sensor case.stl\ncolor: #DC2626',
            ),
        ).toEqual({
            file: '/drive/files/abc123',
            design: '',
            name: 'Sensor case.stl',
            color: '#dc2626',
        });
    });

    it('or one of the space’s designs, by its ref', () => {
        expect(readModelFence('design: k3x9m2p7qa\nname: Case')).toEqual({
            file: '',
            design: 'k3x9m2p7qa',
            name: 'Case',
            color: '',
        });
        expect(designBlock('k3x9m2p7qa', 'Case').content[0].text).toBe(
            'design: k3x9m2p7qa\nname: Case',
        );
    });

    it('shows nothing without a Drive file of this app', () => {
        expect(readModelFence('name: case.stl')).toBeNull();
        expect(readModelFence('file: https://example.com/case.stl')).toBeNull();
    });

    it('leaves out a colour it cannot use', () => {
        expect(
            readModelFence('file: /drive/files/abc\ncolor: red')?.color,
        ).toBe('');
    });

    it('writes back what it reads, leaving out what is empty', () => {
        const text = writeModelFence({
            file: '/drive/files/abc',
            name: 'lid.3mf',
            color: '',
        });

        expect(text).toBe('file: /drive/files/abc\nname: lid.3mf');
        expect(readModelFence(text)?.name).toBe('lid.3mf');
    });

    it('is a code block the editor shows as a model', () => {
        expect(modelBlock('/drive/files/abc', 'case.stl')).toEqual({
            type: 'codeBlock',
            attrs: { language: 'model' },
            content: [
                {
                    type: 'text',
                    text: 'file: /drive/files/abc\nname: case.stl',
                },
            ],
        });
    });
});
