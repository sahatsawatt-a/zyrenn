// The caps and the kinds of line the inspector offers a connector.
import type { HeadType, Item } from '../items';

/** What either end of a connector can be capped with, for the inspector. */
export const HEAD_TYPES: { value: HeadType; label: string }[] = [
    { value: 'none', label: 'None' },
    { value: 'arrow', label: 'Arrow' },
    { value: 'open', label: 'Open' },
    { value: 'triangle', label: 'Hollow arrow (is a kind of)' },
    { value: 'circle', label: 'Circle' },
    { value: 'circle_open', label: 'Ring' },
    { value: 'diamond', label: 'Diamond (is made of)' },
    { value: 'diamond_open', label: 'Hollow diamond (has)' },
    { value: 'bar', label: 'Bar (one)' },
    { value: 'one_only', label: 'One and only one' },
    { value: 'many', label: 'Many' },
    { value: 'one_many', label: 'One or many' },
    { value: 'zero_one', label: 'Zero or one' },
    { value: 'zero_many', label: 'Zero or many' },
];

/** What a line is capped and drawn with, as one choice. */
export type ConnectorLook = Pick<Item, 'startHead' | 'endHead' | 'lineStyle'>;

/**
 * The kinds of line a diagram is drawn with, each a pair of caps and a dash
 * chosen together: picking "Inherits" is quicker than knowing it is a solid
 * line with a hollow arrow.
 */
export const CONNECTOR_TYPES: {
    id: string;
    label: string;
    group: 'Lines' | 'Class diagram' | 'Data model';
    look: ConnectorLook;
}[] = [
    {
        id: 'arrow',
        label: 'Arrow',
        group: 'Lines',
        look: { startHead: 'none', endHead: 'arrow', lineStyle: 'solid' },
    },
    {
        id: 'line',
        label: 'Line',
        group: 'Lines',
        look: { startHead: 'none', endHead: 'none', lineStyle: 'solid' },
    },
    {
        id: 'two-way',
        label: 'Both ways',
        group: 'Lines',
        look: { startHead: 'arrow', endHead: 'arrow', lineStyle: 'solid' },
    },
    {
        id: 'dashed',
        label: 'Dashed arrow',
        group: 'Lines',
        look: { startHead: 'none', endHead: 'arrow', lineStyle: 'dashed' },
    },
    {
        id: 'association',
        label: 'Uses',
        group: 'Class diagram',
        look: { startHead: 'none', endHead: 'open', lineStyle: 'solid' },
    },
    {
        id: 'dependency',
        label: 'Depends on',
        group: 'Class diagram',
        look: { startHead: 'none', endHead: 'open', lineStyle: 'dashed' },
    },
    {
        id: 'inheritance',
        label: 'Is a kind of',
        group: 'Class diagram',
        look: { startHead: 'none', endHead: 'triangle', lineStyle: 'solid' },
    },
    {
        id: 'realization',
        label: 'Implements',
        group: 'Class diagram',
        look: { startHead: 'none', endHead: 'triangle', lineStyle: 'dashed' },
    },
    {
        id: 'aggregation',
        label: 'Has',
        group: 'Class diagram',
        look: {
            startHead: 'diamond_open',
            endHead: 'none',
            lineStyle: 'solid',
        },
    },
    {
        id: 'composition',
        label: 'Is made of',
        group: 'Class diagram',
        look: { startHead: 'diamond', endHead: 'none', lineStyle: 'solid' },
    },
    {
        id: 'one-to-one',
        label: 'One to one',
        group: 'Data model',
        look: {
            startHead: 'one_only',
            endHead: 'one_only',
            lineStyle: 'solid',
        },
    },
    {
        id: 'one-to-many',
        label: 'One to many',
        group: 'Data model',
        look: {
            startHead: 'one_only',
            endHead: 'one_many',
            lineStyle: 'solid',
        },
    },
    {
        id: 'one-to-any',
        label: 'One to zero or many',
        group: 'Data model',
        look: {
            startHead: 'one_only',
            endHead: 'zero_many',
            lineStyle: 'solid',
        },
    },
    {
        id: 'one-to-optional',
        label: 'One to zero or one',
        group: 'Data model',
        look: {
            startHead: 'one_only',
            endHead: 'zero_one',
            lineStyle: 'solid',
        },
    },
    {
        id: 'many-to-many',
        label: 'Many to many',
        group: 'Data model',
        look: {
            startHead: 'one_many',
            endHead: 'one_many',
            lineStyle: 'solid',
        },
    },
];

/** The kind of line this one is drawn as, if it is one of them. */
export const connectorTypeOf = (line: ConnectorLook) =>
    CONNECTOR_TYPES.find(
        ({ look }) =>
            look.startHead === line.startHead &&
            look.endHead === line.endHead &&
            look.lineStyle === line.lineStyle,
    );
