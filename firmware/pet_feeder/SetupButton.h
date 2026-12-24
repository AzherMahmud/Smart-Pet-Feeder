#pragma once

/** Debounced long-press on the setup button. */
namespace SetupButton {
  void begin();
  bool longPressed(); // call often; true once per hold
}
