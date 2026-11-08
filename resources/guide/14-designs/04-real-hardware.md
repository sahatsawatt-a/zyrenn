# Try it on real hardware

**Where to find it:** Menu > **3D** > **Designs** > a robot > **Robot** > **Drive the real one**, and Menu > **Circuits** > a circuit > **Upload to a real Uno**.

Once a robot works in 3D, the same app drives the real one. Do these checks in order: each proves one link before the next depends on it.

## 1. A real Uno on USB

You need Chrome or Edge on a computer (not a phone), an Arduino Uno and its USB cable.

1. Open a circuit with an Uno, press **Sketch**, write or paste a blink sketch, and press **Run** so it compiles.
2. Plug the Uno in, press **Upload to a real Uno**, and choose its port (on Linux it is usually `ttyACM0` or `ttyUSB0`).
3. The progress bar fills and the Uno's LED blinks. "No answer from the board" means the wrong port, or another program (the Arduino IDE's serial monitor) holding it.

## 2. A real servo from the robot panel

1. Wire an SG90: brown to GND, red to 5 V, orange to pin 9.
2. Upload this sketch (it needs the ArduinoJson library). It reads lines like `{"set":{"shoulder":45}}` at 115200 and turns the servo; use your joint's name in place of `shoulder`. The panel's angles run round the middle (−90 to 90), so it adds 90 for the servo.

    ```cpp
    #include <ArduinoJson.h>
    #include <Servo.h>
    Servo shoulder;
    void setup() { Serial.begin(115200); shoulder.attach(9); }
    void loop() {
      if (!Serial.available()) return;
      JsonDocument message;
      if (deserializeJson(message, Serial.readStringUntil('\n'))) return;
      if (message["set"]["shoulder"].is<float>()) {
        shoulder.write(constrain(message["set"]["shoulder"].as<float>() + 90, 0, 180));
      }
    }
    ```

3. In the robot's panel open **Drive the real one**, pick **A board on USB**, then **Choose the board**.
4. Drag the shoulder slider: the real servo turns with the 3D one.

## 3. An ESP32 over Wi-Fi, as a Thing

1. In **Things**, press **New thing** and name it. It opens on its own page, with a tab for each side of it: **Live**, **Wired to it** and **Program**. The tab you are on stays in the address, so a link opens the same one; on a phone the tabs are a menu.
2. List what is wired to it on its **Wired to it** tab (below). Its **Program** tab then holds the sketch made from those parts. Plug the ESP32 into the computer you are at, then under **On USB** press **Set up** and pick its port: its program is compiled and written to it, and it starts again running it. Type your Wi-Fi's name and password under **Its Wi-Fi** and press **Give it to the board**. The board keeps them itself, never Zyrenn. (Or press **Download .ino** and upload it with the Arduino IDE, then type `join <Wi-Fi name> | <password>` in its serial monitor at 115200.)
3. The ESP32 must be on the same Wi-Fi as this computer, and this computer must let it reach port **1883**. If the thing never shows **online**, check the firewall (on Ubuntu: `sudo ufw allow 1883/tcp`).
4. When it shows online (the dot by its name on its page turns green), its **Live** tab draws each number it says as a graph of its own, as it says it.
5. In a robot's panel, **Drive the real one** > **A thing (MQTT)** > pick it. Sliders and keys now move the real robot. Switch on **Follow it** and the 3D shows where the real one says its joints are.

### What is wired to it

On a thing's **Wired to it** tab, list what is connected to its board. Pick the board (**ESP32 DevKit** or **Arduino Uno**), then **Add a part** and choose its kind: a servo (180° or 360°), a DC motor through a driver, a relay, an LED, an analog sensor, a soil moisture sensor, a DHT22, an HC-SR04, a button, an I²C device, or a plain input or output. Give it a name, which is what its readings and moves are called, and pick its pins. Each pin says what it can do: **reads only**, **ADC1**, **ADC2**, **strapping**. Press **Keep**.

- **Everyday settings** show with the part: how far a servo turns, when a relay is on, a reading's unit, where an output rests and how long it may stay on.
- **Expert settings** hold the rest: a servo's pulse range and PWM frequency, the ADC's resolution and attenuation, pull-ups, debounce, how often it reads and how many readings it averages, decimals, and two calibration points that turn raw readings into real ones.
- **Every output stays on for 3 s at most** unless its part says otherwise, and never longer than the thing's cap, 10 s. An expert can raise the cap at the bottom of the section, to 600 s.
- **Wiring that won't work is said beside the part**, in red: a pin that only reads used for an output, two parts on one pin, an analog sensor on an ADC2 pin (they don't read while Wi-Fi is on), or an HC-SR04's 5 V echo straight into a pin. Things worth a look show in amber, such as a strapping pin, or a bare DHT22 without its pull-up. It is kept anyway, as a bench being wired is often wrong for a while.
- **From a circuit:** paste a Circuits drawing's address and press **Read**. Every part wired to its board's pins is listed, with its kind and pins. **Use these** puts them in place of the thing's parts; press **Keep** to keep them.

### Testing its parts

Under **Tests** on a thing's **Wired to it** tab, each part has a guided test, and shows its last result. Press **Test** on one, or **Test all** to go through them in turn. The thing must be on.

- **What it asks:** a knob is turned to one end and then the other. A soil sensor is held in the air, then put in water: those two readings become its calibration. A DHT22 should give a reading within 5 s. An HC-SR04 sees your hand at 10 cm, then at 30 cm. A button is pressed and let go.
- **What moves by itself:** a servo goes to 45° and then 135°, 3 s each, or turns 3 s if it is a 360° one. A relay, LED or output comes on for 2 s, and a motor runs 3 s. Each ends at rest, and Zyrenn tells the board to stop after it anyway. It asks first that what moves is clear, and for a pump, that its outlet is in a pot or a cup.
- **While it runs:** what to do now, how long is left and what it has seen show at the top. **Stop** ends it.
- **A failed test says why**, as the bench showed: no reading means check its 3V3, GND and signal wires; everything reading 0 means the power dipped; an HC-SR04's echo straight into a pin needs its divider; a board that doesn't take an output's test isn't running its program from the Program tab.
- Over MCP: `run-thing-test` (one part, or all) and `get-thing-tests`.

### Its program

The sketch on a thing's **Program** tab is made from its parts and made again when they change. It reads each part at its interval and says each reading by its part's name. When told to move an output it moves it, then puts it back at rest when that part's time is up. It also does **stop** and **test**. An ESP32 finds this computer by its name on the network, so it still finds it after the router gives the computer a new address, and tries the address written in the sketch when nothing answers to the name. In the serial monitor it takes `status`, `read`, `stop`, `test <part>` and `forget` (the Wi-Fi).

- **Your own code** goes between the `// ---- your own: … ----` marks. There is one each for includes, globals, setup, loop, and what it is told (`told`, inside `act()`, the message as `message`). Press **Keep**: what is between the marks is kept when the sketch is made again.
- **Changed anywhere else**, Keep says which line, and offers **Keep it as my own sketch**. A sketch of your own stays as you wrote it when the parts change; **…** > **Back to made from its parts** returns to the made one, with your own code still in its places.
- **Compile** compiles it on the server for the thing's board (the ESP32's or the Uno's), unsaved edits too. It says how much program and memory it takes, or lists each mistake by its line, the line marked. Warnings are listed by line too, in amber; a sketch with warnings still compiles. An ESP32's takes about 25 s, and longer the first time after the compiler starts.
- **Libraries:** a sketch made from its parts already has what it needs. For more (a display, another sensor), press **Add a library**, look for it by a few words in the Arduino library list, and press **Add**, then `#include` it in your own code. It is installed on the server the first time the sketch compiles. The **×** on a library takes it off.
- The sketch is shown with `<its secret>` in place of the secret. **Download .ino** fills it in, so keep the file to yourself.
- An **Arduino Uno** has no Wi-Fi: its sketch talks over USB instead, a JSON message a line each way.
- Over MCP: `get-thing-sketch` (with `find_library` to look in the library list), `update-thing-sketch` (your own code by place, a whole sketch, its libraries) and `compile-thing`.

### On USB

**On USB**, at the bottom of a thing's **Program** tab, works from any computer the board is plugged into, in Chrome or Edge, with Zyrenn opened at its `https://` address. It doesn't work on a phone, in Firefox or Safari, or at a plain `http://` address.

- **Set up** compiles its program on the server, its secret in it, and writes it to the board: an ESP32 with Espressif's esptool, an Uno as the Arduino IDE does. A bar shows how much is written. Then the board starts again.
- **Its Wi-Fi** (an ESP32's) sends the name and password to the board over USB. The password is never shown, kept or sent to Zyrenn, and the box empties once it is given.
- **Serial monitor** shows what the board prints, and sends a line you type: `status`, `read`, `stop`, `test <part>`. The lines it was sent show in colour, a Wi-Fi password as dots.
- **Let go** frees the port for the Arduino IDE or another tab.
- **If the port won't open:** close anything else using it, such as the Arduino IDE's Serial Monitor. On Linux, Chrome may also need your user in the `dialout` group: run `sudo usermod -aG dialout $USER`, then log out and back in. On Windows, install the board's USB driver (CP210x or CH340) if it doesn't show.
- **If writing fails:** hold the board's **BOOT** button while it starts, or unplug it and plug it in again, then press **Set up** again.
- **Over MCP**, for a board plugged into the machine Zyrenn runs on (admins only): `list-usb-boards`, `flash-thing` and `thing-serial`, which also gives it its Wi-Fi without the password ever coming back.

### Moving it

At the top of a thing's **Live** tab, under **Move it**, each part that moves has its own control. A servo has a slider for its angle. A 360° servo or a motor has a speed slider, with **stop** in the middle. A relay, LED or output has **On** and **Off**, or a slider with PWM.

- **for** sets how long each move lasts: 1, 3, 5 or 10 s, 3 unless you change it. Then it goes back to rest by itself. A part never stays on past its own longest (Wired to it), so a relay set to 2 s stays on 2 s even when 10 is chosen.
- **Stop all**, the big red button, puts everything back at rest at once. It goes through Zyrenn, so it works even when the page has lost its own link.
- **Tell it a message of your own (JSON)**, folded at the bottom, still sends anything you write. It opens as rows, a name and a value each: **set**, and under it a part that moves. Each name offers what fits there: at the top, the words the thing understands (**set**, **for**, **stop**, **test**); under **set**, the parts that move, by name. The JSON the rows make is in the box below, where you can also write it yourself; **Just the JSON** folds the rows away. For example, set **arm** to 45 and press **Send**, and the servo called arm turns to 45°.
- Over MCP: `move-thing` (an output, a value and a time, capped as on the page) and `stop-thing`.

### Reading what it says

Under **Readings** on a thing's **Live** tab, every number in its messages gets a live graph. A reading of one of its parts is named by that part, and shown in its unit and to its decimals (Wired to it): `{"sensors":{"soil":2450}}` shows as **soil 25%**. Numbers of no part show by where they are in the message, **sensors.knob**.

- **Calibration** turns a raw reading into a real one. On a part's **Expert settings**, give two raw readings and what each really is, such as dry 2900 = 0 % and in water 1100 = 100 %. Every reading between follows the straight line, and readings past either end stay at that end. **Set from now** fills a raw reading from what the part says at that moment. A soil sensor's test (above) sets both points for you.
- A calibrated reading shows its raw value small beneath it. The graphs, and the alerts, use the real values.

- Each graph shows the last 2 minutes, scaled to fit, with the latest value in large type.
- A reading that is only ever 0 and 1, or true and false, shows as a light, **On** or **Off**.
- A reading that stops coming, a sensor unplugged, say, greys out with how long since it was heard. It doesn't drop to 0.
- **Pause** holds the graphs still to read them; **Go on** catches up.
- The **…** menu hides a reading, or puts it on one graph with another (each keeps its own scale). Hidden readings are listed under the graphs, to show again. This browser remembers both for each thing.
- **The messages as said** unfolds the messages word for word.

### Over days, and alerts

Under its live graphs on the **Live** tab, **Over days** shows each reading over the last **Hour**, **Day** or **Week**: its average as a line, its lowest and highest as a band, as calibrated. Each reading is kept a minute at a time, for 30 days. **CSV** gives all of it, a line a minute.

On a thing's **Alerts** tab, **Add an alert** watches one reading, or whether it is on, with no workflow to build: "soil below 30% for 10 min", "offline for 5 min".

- **When it's told:** once each time it starts, then quiet for a while (60 minutes unless you say). **Say when it's back to normal** tells you when it ends.
- **Where it's told:** in Zyrenn Chat, in a room of your own called **Thing alerts**, or through one of your Telegram or LINE connections, to the chat or user you name there.
- **Its state:** each alert shows whether it is watching, holding (the reading has crossed but not for long enough yet), or going on now, and when it was last told. The switch stops one without taking it away.
- **Make a workflow from this** turns an alert into a workflow of its own: started by the thing, an If with the same rule, and the message. Change it from there for anything more.
- Over MCP: `get-thing-history`, `list-thing-alerts` and `save-thing-alert`.

## 4. Let a workflow listen

In **Workflows**, start one with **A thing says something** (only when a reading changes, or every message) and use **Tell a thing** to answer: for example, a message in Telegram when the distance sensor sees something closer than 20 cm.

## When something doesn't connect

- **Upload stalls:** close anything else using the port and unplug and replug the board.
- **The thing stays offline:** type `status` in its serial monitor. It says whether it has joined the Wi-Fi and logged in. Check the Wi-Fi name and password (`join` again) and port 1883. It says where it looked for the server: by name, then the address in the sketch.
- **The servo jitters or the board resets:** power the servo from its own 5 V supply, with its ground joined to the board's.
