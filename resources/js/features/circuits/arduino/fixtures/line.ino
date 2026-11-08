// An IR line sensor module's DO on pin 4 and AO on A1: pin 13 follows DO,
// pin 12 is high while AO reads past half way
void setup() {
  pinMode(4, INPUT);
  pinMode(12, OUTPUT);
  pinMode(13, OUTPUT);
}

void loop() {
  digitalWrite(13, digitalRead(4));
  digitalWrite(12, analogRead(A1) > 512);
}
