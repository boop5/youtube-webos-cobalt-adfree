// Stands in for the 17.x CDM (MOCK_CDM) and for LG's wrapper, whose CobaltCdm
// implements the same abstract class.
#include "widevine_ce/cdm.h"
#include <string>

struct Interface {
  virtual void onTimerExpired(void*) = 0;
  virtual ~Interface() {}
  virtual int getProvisioningStatus() = 0;
  virtual int getProvisioningRequest(std::string* request) = 0;
};
class CobaltCdm : public Interface {
 public:
  void onTimerExpired(void*) override;
  int getProvisioningStatus() override;
  int getProvisioningRequest(std::string* request) override;
};
void CobaltCdm::onTimerExpired(void*) {}
int CobaltCdm::getProvisioningStatus() { return 1; }
int CobaltCdm::getProvisioningRequest(std::string* request) { *request = "request"; return 0; }

#ifdef MOCK_CDM
#define CDM(name) __asm__("_ZN8widevine3Cdm" name)
using widevine::Cdm;
int Initialize(int, void*, void*, void*, int) CDM(
    "10initializeENS0_16SecureOutputTypeEPNS0_8IStorageEPNS0_6IClockEPNS0_6ITimerENS0_8LogLevelE");
int Initialize(int output, void*, void*, void*, int) { return output == Cdm::kNoSecureOutput ? 0 : 2; }
void* Create(void*, void*, bool) CDM("6createEPNS0_14IEventListenerEPNS0_8IStorageEb");
void* Create(void*, void*, bool) { return static_cast<Interface*>(new CobaltCdm); }
const char* Version() CDM("7versionEv");
const char* Version() { return "17.1.2"; }
#endif
