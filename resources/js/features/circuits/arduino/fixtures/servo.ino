// A servo on pin 9 at 90 degrees, then at 0 after half a second; pin 5 left
// low and pin 13 high, to tell a pin that never changes
#include <Servo.h>

Servo s;

void setup() {
  pinMode(5, OUTPUT);
  pinMode(13, OUTPUT);
  digitalWrite(13, HIGH);
  s.attach(9);
  s.write(90);
  delay(500);
  s.write(0);
}

void loop() {
}
