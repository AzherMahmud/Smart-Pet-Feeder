#pragma once
#include <Arduino.h>

/** Setup mode: the ESP32's own Wi-Fi network and the page at http://192.168.4.1 */
namespace Portal {
  /** Opens the setup Wi-Fi. If `automatic`, it closes again once the saved Wi-Fi is back. */
  void open(bool automatic = false);
  void close();
  bool active();
  String line(int row); // text for the LCD while active
  void loop();
}
