#pragma once

/** Setup mode: the ESP32's own Wi-Fi network and the page at http://192.168.4.1 */
namespace Portal {
  void open();
  void close();
  bool active();
  void loop();
}
