// analogWrite on a pin of each timer: 9 (timer 1), 6 (timer 0, fast PWM) and 3 (timer 2)
void setup() {
  pinMode(9, OUTPUT);
  pinMode(6, OUTPUT);
  pinMode(3, OUTPUT);
  analogWrite(9, 128);
  analogWrite(6, 200);
  analogWrite(3, 64);
}

void loop() {
}
