// An HC-SR04 with TRIG on pin 9 and ECHO on pin 10: a 10 us pulse, then
// pulseIn() times the echo (30 ms at most) and says it, every 5 ms
void setup() {
  Serial.begin(115200);
  pinMode(9, OUTPUT);
  pinMode(10, INPUT);
}

void loop() {
  digitalWrite(9, LOW);
  delayMicroseconds(2);
  digitalWrite(9, HIGH);
  delayMicroseconds(10);
  digitalWrite(9, LOW);
  unsigned long us = pulseIn(10, HIGH, 30000UL);
  Serial.println(us);
  delay(5);
}
