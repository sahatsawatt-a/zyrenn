// A pull-up read straight after it is turned on, in the same breath: an
// open button on pin 2 reads HIGH from the first, as on the chip.
void setup() {
  Serial.begin(9600);
  pinMode(2, INPUT_PULLUP);
  Serial.println(digitalRead(2) == HIGH ? "high" : "low");
}

void loop() {}
