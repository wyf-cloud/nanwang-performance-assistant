import {describe,it,expect} from 'vitest'
import {connectorMetadata} from '../tools/connector-metadata.mjs'

describe('连接器版本信息',()=>{
 it('普通本机服务不冒充已安装的自动启动连接器',()=>{
  expect(connectorMetadata({})).toEqual({product:'nanwang-connector',connectorVersion:null,managed:false})
  expect(connectorMetadata({NW_CONNECTOR_MANAGED:'1'}).managed).toBe(false)
 })
 it('只有提供有效版本和托管标志时才显示托管状态',()=>{
  expect(connectorMetadata({NW_CONNECTOR_VERSION:' 1.0.0 ',NW_CONNECTOR_MANAGED:'1'})).toMatchObject({connectorVersion:'1.0.0',managed:true})
  expect(connectorMetadata({NW_CONNECTOR_VERSION:'1.0.0-beta.1'})).toMatchObject({connectorVersion:'1.0.0-beta.1',managed:false})
 })
 it.each(['invalid','<script>','',123,undefined])('无效版本 %s 不显示为已安装',version=>{
  expect(connectorMetadata({NW_CONNECTOR_VERSION:version,NW_CONNECTOR_MANAGED:'1'})).toMatchObject({connectorVersion:null,managed:false})
 })
})
