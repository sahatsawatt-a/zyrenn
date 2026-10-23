// Pin 13 follows a button on pin 2 (pulled up), pin 12 lights past half way on A0, and it says when it starts
void setup() {
  Serial.begin(9600);
  pinMode(2, INPUT_PULLUP);
  pinMode(12, OUTPUT);
  pinMode(13, OUTPUT);
  Serial.println("ready");
}

void loop() {
  digitalWrite(13, digitalRead(2));
  digitalWrite(12, analogRead(A0) > 512);
}
