// A circuit's sketch driving its robot (#146): an Uno with two L298Ns, two
// motors and an HC-SR04, its sketch naming the sample car. Run, the car
// drives at the wall of the box; its HC-SR04 hears the twin's distance, and
// the sketch stops it short of the wall.
import { open, runBoard, SHOTS, steady, tinker } from './harness.mjs';
import { SAMPLES } from '../../resources/js/features/robots/samples.ts';

const RUN = Date.now().toString().slice(-6);
const OWNER = process.env.E2E_EMAIL ?? 'test@example.com';
const CAR = SAMPLES.find((each) => each.key === 'car').source;

const CIRCUIT = `U1: arduino uno
U2: l298n
U4: l298n
M1: motor
M2: motor
U3: hcsr04
B1: battery 6V
B1.+ -- U2.12V
B1.+ -- U4.12V
B1.- -- U2.GND
B1.- -- U4.GND
U2.GND -- U1.GND
U1.D7 -- U2.IN1
U1.D8 -- U2.IN2
U1.D5 -- U2.ENA
U1.D4 -- U4.IN1
U1.D2 -- U4.IN2
U1.D6 -- U4.ENA
U2.OUT1 -- M1.1
U2.OUT2 -- M1.2
U4.OUT1 -- M2.1
U4.OUT2 -- M2.2
U1.5V -- U3.VCC
U3.GND -- U1.GND
U1.D9 -- U3.TRIG
U1.D10 -- U3.ECHO`;

const SKETCH = (car) => `// robot: ${car}
// Drive ahead until the HC-SR04 sees something within 20 cm, then stop
const int TRIG = 9, ECHO = 10;

void drive(bool on) {
  digitalWrite(7, on); digitalWrite(8, LOW); analogWrite(5, on ? 200 : 0);
  digitalWrite(4, on); digitalWrite(2, LOW); analogWrite(6, on ? 200 : 0);
}

void setup() {
  pinMode(TRIG, OUTPUT);
  pinMode(ECHO, INPUT);
  pinMode(7, OUTPUT); pinMode(8, OUTPUT); pinMode(5, OUTPUT);
  pinMode(4, OUTPUT); pinMode(2, OUTPUT); pinMode(6, OUTPUT);
}

void loop() {
  digitalWrite(TRIG, LOW);
  delayMicroseconds(2);
  digitalWrite(TRIG, HIGH);
  delayMicroseconds(10);
  digitalWrite(TRIG, LOW);
  long cm = pulseIn(ECHO, HIGH, 30000UL) / 58;
  drive(cm == 0 || cm > 20);
  delay(30);
}`;

const as = `$u = App\\Models\\User::where('email', '${OWNER}')->firstOrFail(); $s = App\\Mcp\\Servers\\UserServer::actingAs($u);`;

const failed = await runBoard(
    '/circuits',
    async (ctx) => {
        const { page, check, soon, afterwards } = ctx;
        const byTest = (id) => page.locator(`[data-test="${id}"]`);
        const base = new URL(page.url()).origin;

        const car = tinker(
            `${as} $s->tool(App\\Mcp\\Tools\\Designs\\CreateDesign::class, ['title' => 'Twin car ${RUN}', 'source' => ${JSON.stringify(CAR)}]); echo $u->designs()->where('title', 'Twin car ${RUN}')->value('ref_id');`,
        );
        afterwards(() =>
            tinker(
                `App\\Models\\Design\\Design::where('ref_id', '${car}')->delete(); echo 'ok';`,
            ),
        );
        tinker(
            `${as} $s->tool(App\\Mcp\\Tools\\Boards\\CreateCircuit::class, ['title' => 'Twin circuit ${RUN}', 'circuit' => ${JSON.stringify(CIRCUIT)}]); echo 'ok';`,
        );
        const board = tinker(
            `echo App\\Models\\Board\\Board::where('title', 'Twin circuit ${RUN}')->value('ref_id');`,
        );
        afterwards(() =>
            tinker(
                `App\\Models\\Board\\Board::where('ref_id', '${board}')->delete(); echo 'ok';`,
            ),
        );
        tinker(
            `${as} $s->tool(App\\Mcp\\Tools\\Boards\\UpdateBoard::class, ['ref_id' => '${board}', 'update_items' => [['id' => 'u1', 'notes' => ${JSON.stringify(SKETCH(car))}]]]); echo 'ok';`,
        );

        await open(page, `${base}/circuits/${board}`);
        await byTest('circuit-robot-show').click();
        await byTest('circuit-robot-panel').waitFor();
        const view = page.locator(
            '[data-test="circuit-robot-panel"] [data-test="robot-view"]',
        );
        const sonar = async () =>
            JSON.parse((await view.getAttribute('data-sensors')) || '{}').sonar;
        await soon(
            'the car its sketch names stands in the box, the wall about 93 cm ahead',
            async () => {
                const now = await sonar();

                return now > 85 && now < 95;
            },
            '',
            { timeout: 20000 },
        );
        await page.screenshot({ path: `${SHOTS}/robot-twin-start.png` });
        check(
            'its motors and sonar are paired with the car’s wheels and sonar',
            (await byTest('circuit-robot-pair-M1').innerText()).includes(
                'left',
            ) &&
                (await byTest('circuit-robot-pair-M2').innerText()).includes(
                    'right',
                ) &&
                (await byTest('circuit-robot-pair-U3').innerText()).includes(
                    'sonar',
                ),
        );

        await byTest('breadboard-by-sketch').click();
        await byTest('breadboard-sketch-run').click();
        await soon(
            'run, the sketch drives the car at the wall: the sonar reads less',
            async () => (await sonar()) < 60,
            '',
            { timeout: 30000 },
        );
        await soon(
            'and its HC-SR04, hearing the twin’s distance, stops it short of the wall',
            async () => {
                const now = await sonar();

                return now > 1 && now < 26;
            },
            '',
            { timeout: 15000 },
        );
        // Still: the same reading, to the centimetre, over a few looks. Short
        // of the wall, not on it (touching reads under 1 cm): the sketch stops it at 20 cm, and what it
        // senses reaches it about 100 ms late at half a metre a second
        const still = await steady(async () => Math.round(await sonar()), {
            timeout: 8000,
            every: 400,
        });
        check(
            'and it stays stopped there',
            still > 1 && still < 26,
            `${still} cm`,
        );
        check(
            'the car is drawn in the pane, its bodies there to see',
            Number(await view.getAttribute('data-drawn')) > 0,
            (await view.getAttribute('data-drawn')) ?? '',
        );
        await page.screenshot({ path: `${SHOTS}/robot-twin.png` });
    },
    { width: 1400, height: 900, canvas: false },
);

process.exitCode = failed ? 1 : 0;
