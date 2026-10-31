// The boards a sketch runs on, as the bench holds them: what a pin gives
// set HIGH, what it sags by, what it may give, what it reads as HIGH and
// LOW, what it takes on a pin before it is harmed, and what its own supply
// pins give. An Uno is a 5 V board; an ESP32 a 3.3 V one, whose pins a 5 V
// sensor would harm.
import { symbolOf, wordsOf } from '@/features/boards/circuit/symbols';
import type { Item } from '@/features/boards/model/items';

/** A supply pin of a board's own: its volts, and what it gives before trouble. */
export type BoardSupply = {
    pin: string;
    volts: number;
    // Behind this much, as a real supply sags
    ohms: number;
    // More than this is a caution, more than `most` a danger
    gives: number;
    most: number;
    // Said of it when asked for too much: "it gives about 50 mA"
    said: string;
    fix: string;
    // From the USB lead: motors starting on it reset the board
    usb?: boolean;
};

export type Board = {
    label: string;
    // A pin set HIGH, and pulled up inside
    logic: number;
    pinOhms: number;
    pullUp: number;
    // What a pin gives for as long as you like, and at the most
    safe: number;
    most: number;
    // An input reads HIGH from `high`, LOW below `low`
    high: number;
    low: number;
    // More than this on a pin harms it
    tolerates: number;
    // All its pins together, a caution and a danger; none when not held to it
    total: [number, number] | null;
    ground: string;
    supplies: BoardSupply[];
    // Pins that are not its inputs and outputs: supplies, ground, reset
    power: RegExp;
    // A pin analogRead reads: any volts at all are a reading on it
    analog: (pin: string) => boolean;
    // Pins that only read: no output, no pull-up inside
    inputOnly: string[];
    // Held HIGH as it starts, it won't start: a strapping pin
    notHighAtStart: string[];
    // A sketch can be run on it on the page
    sketch: boolean;
    // A pin as a sketch numbers it: D9 is 9, GPIO4 is 4
    number: (pin: string) => string;
};

const UNO: Board = {
    label: 'Arduino Uno',
    logic: 5,
    pinOhms: 25,
    pullUp: 35000,
    safe: 0.02,
    most: 0.04,
    high: 3,
    low: 1.5,
    tolerates: 5.5,
    total: [0.1, 0.2],
    ground: 'GND1',
    supplies: [
        {
            pin: '5V',
            volts: 5,
            ohms: 0.2,
            gives: 0.45,
            most: 0.45,
            said: 'from USB it gives about 0.5 A',
            fix: 'Power the motors from a battery pack of their own (4 × AA, 6 V), its − joined to {name}’s GND, and take them off the 5V pin.',
            usb: true,
        },
        {
            pin: '3V3',
            volts: 3.3,
            ohms: 1,
            gives: 0.05,
            most: 0.15,
            said: 'it gives about 50 mA',
            fix: 'Take what needs more from the 5V pin, or a 3.3 V regulator of its own.',
        },
    ],
    power: /^(GND\d|5V|3V3|VIN|NC|IOREF|RESET|AREF)$/,
    analog: (pin) => /^A\d$/.test(pin),
    inputOnly: [],
    notHighAtStart: [],
    sketch: true,
    number: (pin) => pin.replace(/^D/, ''),
};

// ESP32-DevKit (V1, 30 pins): 3.3 V logic; GPIO 34 to 39 only read; its
// 3V3 pin is the rail the chip itself runs on, from an AMS1117
const ESP32: Board = {
    label: 'ESP32 DevKit',
    logic: 3.3,
    pinOhms: 20,
    pullUp: 45000,
    safe: 0.02,
    most: 0.04,
    high: 2.5,
    low: 0.8,
    tolerates: 3.6,
    total: null,
    ground: 'GND',
    supplies: [
        {
            pin: 'VIN',
            volts: 5,
            ohms: 0.2,
            gives: 0.25,
            most: 0.45,
            said: 'from USB it gives about 0.5 A, and the ESP32 itself takes up to half of that with Wi-Fi on',
            fix: 'Power the motors from a battery pack of their own (4 × AA, 6 V), its − joined to {name}’s GND, and take them off the VIN pin.',
            usb: true,
        },
        {
            pin: '3V3',
            volts: 3.3,
            ohms: 0.3,
            gives: 0.3,
            most: 0.6,
            said: 'its regulator gives about 1 A at most, and the ESP32 itself takes up to 0.5 A of it with Wi-Fi on',
            fix: 'Take what needs more from VIN (5 V), or a 3.3 V regulator of its own.',
        },
    ],
    power: /^(GND\d?|VIN|3V3|EN)$/,
    analog: (pin) =>
        /^GPIO(0|2|4|12|13|14|15|25|26|27|32|33|34|35|36|39)$/.test(pin),
    inputOnly: ['GPIO34', 'GPIO35', 'GPIO36', 'GPIO39'],
    notHighAtStart: ['GPIO12'],
    sketch: false,
    number: (pin) =>
        pin === 'TX0' ? '1' : pin === 'RX0' ? '3' : pin.replace(/^GPIO/, ''),
};

/** Each board by its part's symbol. */
export const BOARDS: Record<string, Board> = {
    bb_uno: UNO,
    bb_esp32: ESP32,
};

/** The board a part is, by its symbol: an Uno's profile for one unknown. */
export const boardOf = (symbol: string | undefined): Board =>
    BOARDS[symbol ?? ''] ?? UNO;

/** Whether a part is a board a sketch runs on. */
export const isBoard = (symbol: string | undefined): boolean =>
    !!symbol && symbol in BOARDS;

/** The volts a board's pin gives HIGH, by "U1.GPIO4": 5 unless it is a 3.3 V board's. */
export const logicOf = (items: Item[], key: string): number => {
    const name = key.split('.')[0];
    const board = items.find(
        (item) =>
            item.kind === 'symbol' &&
            symbolOf(item.symbol)?.sim === 'arduino' &&
            wordsOf(item).name === name,
    );

    return boardOf(board?.symbol).logic;
};
