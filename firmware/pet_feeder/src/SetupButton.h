#pragma once

/** Long press on the setup button. Uses an interrupt, so it also works while the feeder is busy. */
namespace SetupButton {
  void begin();
  bool longPressed(); // true once per hold
}
