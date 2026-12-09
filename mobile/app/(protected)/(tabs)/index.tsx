import React from 'react';
import { MapScreen } from '../../../src/screens/MapScreen';
import { useMapSession } from '../_layout';

export default function MapTabRoute() {
  const {
    session,
    backendWsUrl,
    onSignOut,
    onServerChanged,
    setIsTabBarHidden,
    activeNavTab,
    setActiveNavTab,
    tabPressCounter,
    setUnreadChatCount,
  } = useMapSession();

  return (
    <MapScreen
      currentUserId={session.userId}
      currentUserName={session.fullName}
      backendWsUrl={backendWsUrl}
      onSignOut={onSignOut}
      onServerChanged={onServerChanged}
      initialTab="map"
      controlledActiveTab={activeNavTab}
      onNavTabChange={setActiveNavTab}
      hideBottomBar={true}
      onTabBarHiddenChange={setIsTabBarHidden}
      externalTabPullUpTrigger={tabPressCounter[activeNavTab]}
      onUnreadChatCountChange={setUnreadChatCount}
    />
  );
}
